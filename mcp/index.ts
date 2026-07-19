#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { GatewayError, TessyrGatewayClient, type AgentAction } from "./api-client.js";

const CHARACTER_LIMIT = 12_000;

function result(text: string, isError = false): CallToolResult {
  const limited = text.length > CHARACTER_LIMIT ? `${text.slice(0, CHARACTER_LIMIT)}\n\nResponse truncated. Query a specific action or receipt ID for less data.` : text;
  return { content: [{ type: "text", text: limited }], ...(isError ? { isError: true } : {}) };
}

function money(amountMinor: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amountMinor / 100);
}

function actionMarkdown(action: AgentAction): string {
  const headline = action.status === "completed" ? "Completed once through Tessyr" : action.decision === "REQUIRE_APPROVAL" ? "Waiting for human approval" : action.decision === "DENY" ? "Blocked before execution" : "Ready to execute";
  const next = action.status === "pending_approval"
    ? "A Finance approver must approve this exact action in Tessyr. Do not change amount, merchant, reason, or idempotency key. Call tessyr_action_status with this action ID after approval."
    : action.status === "completed"
      ? "No further payment call is needed. Use tessyr_receipt_get for audit evidence."
      : action.status === "denied"
        ? "Do not retry by changing fields to bypass policy. Request a new grant or ask a human to create a new action."
        : "Repeat the same tessyr_payment_create call with the same idempotency key to execute the already-approved exact action.";
  return `# Tessyr payment decision\n\n- **Status:** ${headline}\n- **Action:** ${action.id}\n- **Merchant:** ${action.merchant.name} (${action.merchant.id})\n- **Amount:** ${money(action.amount_minor)}\n- **Reason code:** ${action.reason_codes.join(", ")}\n- **Receipt:** ${action.receipt_id}\n\n## Next step\n\n${next}`;
}

function gatewayResult<T>(operation: () => Promise<T>, render: (value: T) => string): Promise<CallToolResult> {
  return operation().then((value) => result(render(value))).catch((error: unknown) => {
    const message = error instanceof GatewayError ? `${error.code}: ${error.message}` : "TESSYR_ERROR: Tessyr could not safely process that request.";
    return result(message, true);
  });
}

export function createTessyrMcpServer(client: TessyrGatewayClient): McpServer {
  const server = new McpServer({ name: "tessyr-mcp-server", version: "0.1.0" });

  server.registerTool(
    "tessyr_whoami",
    {
      title: "Show Tessyr authority",
      description: "Read the connected agent identity and active local grant. Use before proposing a payment to learn the environment and automatic/absolute spend limits.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async () => gatewayResult(() => client.whoami(), (context) => `# Tessyr authority\n\n- **Agent:** ${context.agent.name} (${context.agent.id})\n- **Environment:** ${context.agent.environment}\n- **Grant:** ${context.grant.id} (${context.grant.status})\n- **Automatic limit:** ${money(context.grant.auto_allow_cap_minor)}\n- **Absolute limit:** ${money(context.grant.absolute_cap_minor)}\n- **Expires:** ${new Date(context.grant.expires_at).toLocaleString()}\n\n${context.notice}`)
  );

  server.registerTool(
    "tessyr_payment_create",
    {
      title: "Create protected payment",
      description: "Request one protected USD payment through Tessyr. It executes only when the exact action is inside an active grant; otherwise it returns a bound approval request or a denial. Use a new idempotency_key for a new business action; reuse the exact same key only to resume the exact approved action. Stripe test mode may be used when configured; no live funds move.",
      inputSchema: {
        amount_minor: z.number().int().min(1).max(250_000).describe("Positive USD amount in minor units. Example: 95000 means USD 950.00."),
        merchant_id: z.string().regex(/^mrc_[a-z0-9_]+$/).max(64).describe("Merchant identifier. Demo values: mrc_confhall, mrc_acme_hosting, mrc_new_vendor."),
        reason: z.string().trim().min(3).max(500).describe("Short business reason for the exact payment."),
        idempotency_key: z.string().trim().min(8).max(100).describe("Stable key unique to this business action. Reuse only for the same amount, merchant, and reason."),
        response_format: z.enum(["markdown", "json"]).default("markdown").describe("Use markdown for a concise agent-facing result or json for structured processing.")
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ amount_minor, merchant_id, reason, idempotency_key, response_format }) => gatewayResult(
      () => client.createPayment({ amount_minor, merchant_id, reason, idempotency_key }),
      (action) => response_format === "json" ? JSON.stringify(action, null, 2) : actionMarkdown(action)
    )
  );

  server.registerTool(
    "tessyr_action_status",
    {
      title: "Check protected action status",
      description: "Read the current status of one Tessyr action after a payment was allowed, denied, or sent for approval. Use the action ID returned by tessyr_payment_create. This does not execute a payment.",
      inputSchema: { action_id: z.string().regex(/^act_\d+$/).max(32).describe("Tessyr action ID returned from tessyr_payment_create."), response_format: z.enum(["markdown", "json"]).default("markdown") },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ action_id, response_format }) => gatewayResult(() => client.getAction(action_id), (action) => response_format === "json" ? JSON.stringify(action, null, 2) : actionMarkdown(action))
  );

  server.registerTool(
    "tessyr_receipt_get",
    {
      title: "Get action receipt",
      description: "Read the tamper-evident evidence chain for one Tessyr receipt. Use after a payment decision or execution to explain what happened without exposing credentials or raw provider data.",
      inputSchema: { receipt_id: z.string().regex(/^rct_\d+$/).max(32).describe("Receipt ID returned by Tessyr."), response_format: z.enum(["markdown", "json"]).default("markdown") },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    async ({ receipt_id, response_format }) => gatewayResult(() => client.getReceipt(receipt_id), (receipt) => {
      if (response_format === "json") return JSON.stringify(receipt, null, 2);
      const events = receipt.events.map((event) => `- **${event.type.replaceAll("_", " ")}** — ${event.summary}`).join("\n");
      return `# Tessyr receipt ${receipt.id}\n\n- **Action:** ${receipt.action.id}\n- **Decision:** ${receipt.action.decision}\n- **Execution:** ${receipt.action.execution.status}\n- **Integrity hash:** ${receipt.integrity ?? "not available"}\n\n## Evidence chain\n\n${events}`;
    })
  );

  return server;
}

async function main(): Promise<void> {
  const server = createTessyrMcpServer(new TessyrGatewayClient());
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Tessyr MCP server connected over stdio.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Tessyr MCP server failed to start.");
  process.exit(1);
});
