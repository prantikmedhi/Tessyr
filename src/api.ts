import type { Action, ApiError, Approval, Bootstrap, Dashboard, PaymentProviderStatus, Receipt } from "./types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init
  });
  const body = (await response.json()) as T | { error: ApiError };
  if (!response.ok) throw (body as { error: ApiError }).error;
  return body as T;
}

export const api = {
  bootstrap: () => request<Bootstrap>("/api/bootstrap"),
  dashboard: () => request<Dashboard>("/api/dashboard"),
  paymentProvider: () => request<PaymentProviderStatus>("/api/integrations/payment-provider"),
  approvals: () => request<{ approvals: Approval[] }>("/api/approvals"),
  receipts: () => request<{ receipts: Receipt[] }>("/api/receipts"),
  receipt: (id: string) => request<Receipt>(`/api/receipts/${id}`),
  evaluate: (body: Record<string, unknown>) => request<Action>("/api/actions/evaluate", { method: "POST", body: JSON.stringify(body) }),
  execute: (action: Action) => request<Action>(`/api/actions/${action.id}/execute`, {
    method: "POST",
    body: JSON.stringify({ action_hash: action.action_hash, idempotency_key: action.idempotency_key })
  }),
  resolveApproval: (id: string, outcome: "APPROVE" | "DENY") => request<Action>(`/api/approvals/${id}/resolve`, {
    method: "POST",
    body: JSON.stringify({ outcome })
  }),
  revoke: (id: string) => request<{ grant: Bootstrap["grant"] }>(`/api/grants/${id}/revoke`, { method: "POST" }),
  reset: () => request<Bootstrap>("/api/lab/reset", { method: "POST" })
};
