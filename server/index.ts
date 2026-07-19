import "./environment.js";
import express, { type NextFunction, type Request, type Response } from "express";
import { join } from "node:path";
import { DomainError, TessyrDomain, type EvaluateInput } from "./domain.js";
import { hasValidAgentBearer, readLocalAgentToken } from "./local-agent.js";
import { executeProtectedPayment, paymentProviderStatus } from "./payment-provider.js";

const app = express();
// This is durable only on the local machine. Production needs a transactional, tenant-scoped store.
const domain = new TessyrDomain(join(process.cwd(), "data", "tessyr-state.json"));
const port = Number(process.env.PORT ?? 8787);
const agentRate = { windowStartedAt: Date.now(), calls: 0 };
const mutationRate = { windowStartedAt: Date.now(), calls: 0 };

function isLocalRequest(request: Request): boolean {
  const address = request.socket.remoteAddress ?? "";
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function localOnly(request: Request, response: Response, next: NextFunction): void {
  if (isLocalRequest(request)) {
    next();
    return;
  }
  response.status(403).json({ error: { code: "LOCAL_ONLY", message: "This local Tessyr demo accepts requests only from this machine." } });
}

function agentOnly(request: Request, response: Response, next: NextFunction): void {
  if (!readLocalAgentToken()) {
    response.status(503).json({ error: { code: "AGENT_GATEWAY_UNCONFIGURED", message: "Create a local agent credential with npm run setup:agent before connecting an AI agent." } });
    return;
  }
  if (!hasValidAgentBearer(request.header("authorization"))) {
    response.status(401).json({ error: { code: "INVALID_AGENT_TOKEN", message: "A valid Tessyr agent credential is required." } });
    return;
  }
  const now = Date.now();
  if (now - agentRate.windowStartedAt >= 60_000) {
    agentRate.windowStartedAt = now;
    agentRate.calls = 0;
  }
  agentRate.calls += 1;
  if (agentRate.calls > 60) {
    response.status(429).json({ error: { code: "RATE_LIMITED", message: "The local agent rate limit is 60 requests per minute." } });
    return;
  }
  next();
}

function routeId(value: string | string[]): string {
  if (typeof value !== "string") throw new DomainError("INVALID_ACTION_SCHEMA", 400, "Route identifiers must be a single string.");
  return value;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function requiredExecutionInput(value: unknown): { action_hash: string; idempotency_key: string } {
  if (!isPlainRecord(value) || Object.keys(value).length !== 2 || typeof value.action_hash !== "string" || typeof value.idempotency_key !== "string") {
    throw new DomainError("INVALID_ACTION_SCHEMA", 400, "Action hash and idempotency key are required.");
  }
  return { action_hash: value.action_hash, idempotency_key: value.idempotency_key };
}

function requiredApprovalOutcome(value: unknown): "APPROVE" | "DENY" {
  if (!isPlainRecord(value) || Object.keys(value).length !== 1 || (value.outcome !== "APPROVE" && value.outcome !== "DENY")) {
    throw new DomainError("INVALID_ACTION_SCHEMA", 400, "Outcome must be APPROVE or DENY.");
  }
  return value.outcome;
}

app.disable("x-powered-by");
app.use(express.json({ limit: "24kb" }));
app.use(localOnly);
app.use((_request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  next();
});
app.use((request, response, next) => {
  if (request.method !== "POST") {
    next();
    return;
  }
  const now = Date.now();
  if (now - mutationRate.windowStartedAt >= 60_000) {
    mutationRate.windowStartedAt = now;
    mutationRate.calls = 0;
  }
  mutationRate.calls += 1;
  if (mutationRate.calls > 180) {
    response.status(429).json({ error: { code: "RATE_LIMITED", message: "The local Action Lab accepts at most 180 state changes per minute." } });
    return;
  }
  next();
});

app.get("/api/health", (_request, response) => response.json({ status: "ok" }));
app.get("/api/bootstrap", (_request, response) => response.json(domain.bootstrap()));
app.get("/api/dashboard", (_request, response) => response.json(domain.dashboard()));
app.get("/api/integrations/payment-provider", (_request, response) => response.json(paymentProviderStatus()));
app.get("/api/approvals", (_request, response) => response.json({ approvals: domain.listApprovals() }));
app.get("/api/receipts", (_request, response) => response.json({ receipts: domain.listReceipts() }));
app.get("/api/receipts/:receiptId", (request, response) => response.json(domain.getReceipt(routeId(request.params.receiptId))));

app.post("/api/actions/evaluate", (request, response) => {
  const action = domain.evaluate(request.body as EvaluateInput);
  response.json(domain.publicAction(action));
});

app.post("/api/actions/:actionId/execute", async (request, response, next) => {
  try {
    const { action_hash, idempotency_key } = requiredExecutionInput(request.body);
    const action = await domain.execute(routeId(request.params.actionId), action_hash, idempotency_key, executeProtectedPayment);
    response.json(domain.publicAction(action));
  } catch (error) {
    next(error);
  }
});

app.post("/api/approvals/:approvalId/resolve", (request, response) => {
  const outcome = requiredApprovalOutcome(request.body);
  const action = domain.resolveApproval(routeId(request.params.approvalId), outcome);
  response.json(domain.publicAction(action));
});

app.post("/api/grants/:grantId/revoke", (request, response) => {
  if (routeId(request.params.grantId) !== "grn_procurement_demo") throw new DomainError("GRANT_NOT_FOUND", 404, "Grant was not found.");
  response.json({ grant: domain.revokeGrant() });
});

app.post("/api/lab/reset", (_request, response) => {
  domain.reset();
  response.json(domain.bootstrap());
});

app.get("/api/agent/whoami", agentOnly, (_request, response) => response.json(domain.agentContext()));
app.get("/api/agent/actions/:actionId", agentOnly, (request, response) => response.json({ action: domain.getAction(routeId(request.params.actionId)) }));
app.get("/api/agent/receipts/:receiptId", agentOnly, (request, response) => response.json({ receipt: domain.getReceipt(routeId(request.params.receiptId)) }));
app.post("/api/agent/actions/payment", agentOnly, async (request, response, next) => {
  try {
    const evaluated = domain.evaluate(request.body as EvaluateInput);
    const action = evaluated.status === "ready_to_execute" ? await domain.execute(evaluated.id, evaluated.hash, evaluated.idempotency_key, executeProtectedPayment) : evaluated;
    response.json({ action: domain.publicAction(action) });
  } catch (error) {
    next(error);
  }
});

app.use((request, _response, next) => {
  next(new DomainError("ROUTE_NOT_FOUND", 404, `No Tessyr endpoint matches ${request.method} ${request.path}.`));
});

app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
  if (error instanceof DomainError) {
    response.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  const parserErrorType = typeof error === "object" && error !== null && "type" in error ? (error as { type?: unknown }).type : undefined;
  if (parserErrorType === "entity.parse.failed") {
    response.status(400).json({ error: { code: "INVALID_JSON", message: "Request bodies must be valid JSON." } });
    return;
  }
  if (parserErrorType === "entity.too.large") {
    response.status(413).json({ error: { code: "PAYLOAD_TOO_LARGE", message: "Request bodies are limited to 24kb." } });
    return;
  }
  console.error("Tessyr API error", error instanceof Error ? error.message : "unknown error");
  response.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Tessyr could not safely complete that request." } });
});

app.listen(port, "127.0.0.1", () => console.log(`Tessyr API listening on http://127.0.0.1:${port}`));
