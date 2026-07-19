export type Decision = "ALLOW" | "DENY" | "REQUIRE_APPROVAL";

export interface Execution {
  status: "not_started" | "completed" | "failed" | "unknown";
  provider_reference?: string;
}

export interface PaymentProviderStatus {
  provider: "stripe" | "simulator";
  mode: "stripe_test" | "simulator";
  ready: boolean;
  message: string;
  payment_method: string | null;
}

export interface Action {
  id: string;
  action_hash: string;
  action_type: "payment.create";
  merchant: { id: string; name: string };
  amount_minor: number;
  currency: string;
  reason: string;
  decision: Decision;
  reason_codes: string[];
  status: "ready_to_execute" | "denied" | "pending_approval" | "completed";
  receipt_id: string;
  approval_id: string | null;
  execution: Execution;
  created_at: string;
  idempotency_key: string;
}

export interface Approval {
  id: string;
  status: "pending" | "approved" | "denied" | "expired" | "cancelled_by_revocation";
  expires_at: string;
  resolved_at: string | null;
  approver: string | null;
  action: Action;
}

export interface ReceiptEvent {
  id: string;
  type: string;
  at: string;
  summary: string;
  hash: string;
  previous_hash: string | null;
  data: Record<string, string | number | null>;
}

export interface Receipt {
  id: string;
  created_at: string;
  action: Action;
  integrity: string | null;
  events: ReceiptEvent[];
}

export interface Grant {
  id: string;
  version: number;
  status: "active" | "revoked";
  expires_at: string;
  auto_allow_cap_minor: number;
  absolute_cap_minor: number;
  merchant_allowlist: string[];
  approval_expires_in_seconds: number;
}

export interface Bootstrap {
  workspace: { id: string; name: string; environment: string };
  agent: { id: string; name: string; owner: string; status: string };
  grant: Grant;
  merchants: { id: string; name: string; approved: boolean }[];
}

export interface Dashboard {
  summary: { pending_approvals: number; blocked_actions: number; expiring_grants: number; recent_actions: number };
  recent_actions: Action[];
  attention: Approval[];
}

export interface ApiError {
  code: string;
  message: string;
}
