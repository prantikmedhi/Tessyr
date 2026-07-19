import { readLocalAgentToken } from "../server/local-agent.js";

export interface AgentAction {
  id: string;
  action_hash: string;
  merchant: { id: string; name: string };
  amount_minor: number;
  currency: string;
  reason: string;
  decision: "ALLOW" | "DENY" | "REQUIRE_APPROVAL";
  reason_codes: string[];
  status: "ready_to_execute" | "denied" | "pending_approval" | "completed";
  receipt_id: string;
  approval_id: string | null;
  execution: { status: "not_started" | "completed" | "failed" | "unknown"; provider_reference?: string };
  created_at: string;
  idempotency_key: string;
}

export interface AgentContext {
  agent: { id: string; name: string; environment: string };
  grant: { id: string; status: string; expires_at: string; auto_allow_cap_minor: number; absolute_cap_minor: number };
  permitted_tools: string[];
  notice: string;
}

export interface AgentReceipt {
  id: string;
  created_at: string;
  integrity: string | null;
  action: AgentAction;
  events: { id: string; type: string; at: string; summary: string; hash: string }[];
}

export class GatewayError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
  }
}

interface GatewayClientOptions {
  baseUrl?: string;
  token?: string;
  fetchImplementation?: typeof fetch;
}

function parseError(value: unknown): GatewayError {
  if (typeof value === "object" && value !== null && "error" in value) {
    const error = value.error;
    if (typeof error === "object" && error !== null && "code" in error && "message" in error && typeof error.code === "string" && typeof error.message === "string") {
      return new GatewayError(error.code, error.message);
    }
  }
  return new GatewayError("GATEWAY_UNAVAILABLE", "Tessyr could not reach the local authority gateway. Start npm run dev and try again.");
}

export class TessyrGatewayClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchImplementation: typeof fetch;

  constructor(options: GatewayClientOptions = {}) {
    const token = options.token ?? readLocalAgentToken();
    if (!token) throw new GatewayError("AGENT_GATEWAY_UNCONFIGURED", "Create a local agent credential with npm run setup:agent, then start npm run dev.");
    this.baseUrl = (options.baseUrl ?? process.env.TESSYR_API_URL ?? "http://127.0.0.1:8787").replace(/\/$/, "");
    this.token = token;
    this.fetchImplementation = options.fetchImplementation ?? fetch;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImplementation(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${this.token}`,
          "Content-Type": "application/json",
          ...(init?.headers ?? {})
        },
        signal: AbortSignal.timeout(8_000)
      });
    } catch {
      throw new GatewayError("GATEWAY_UNAVAILABLE", "Tessyr could not reach the local authority gateway. Start npm run dev and try again.");
    }
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) throw parseError(body);
    return body as T;
  }

  async whoami(): Promise<AgentContext> {
    return this.request<AgentContext>("/api/agent/whoami");
  }

  async createPayment(input: { amount_minor: number; merchant_id: string; reason: string; idempotency_key: string }): Promise<AgentAction> {
    const body = {
      request_id: `req_mcp_${crypto.randomUUID()}`,
      action_type: "payment.create" as const,
      resource: { merchant_id: input.merchant_id },
      parameters: { amount_minor: input.amount_minor, currency: "USD", reason: input.reason },
      grant_id: "grn_procurement_demo",
      idempotency_key: input.idempotency_key
    };
    const result = await this.request<{ action: AgentAction }>("/api/agent/actions/payment", { method: "POST", body: JSON.stringify(body) });
    return result.action;
  }

  async getAction(actionId: string): Promise<AgentAction> {
    const result = await this.request<{ action: AgentAction }>(`/api/agent/actions/${encodeURIComponent(actionId)}`);
    return result.action;
  }

  async getReceipt(receiptId: string): Promise<AgentReceipt> {
    const result = await this.request<{ receipt: AgentReceipt }>(`/api/agent/receipts/${encodeURIComponent(receiptId)}`);
    return result.receipt;
  }
}
