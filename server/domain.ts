import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export type Decision = "ALLOW" | "DENY" | "REQUIRE_APPROVAL";
export type ApprovalOutcome = "APPROVE" | "DENY";
export type ExecutionStatus = "not_started" | "completed" | "failed" | "unknown";
export type PaymentExecutor = (input: PaymentExecutionInput) => Promise<PaymentExecutionResult>;

export interface PaymentExecutionInput {
  actionId: string;
  actionHash: string;
  idempotencyKey: string;
  merchantId: string;
  merchantName: string;
  amountMinor: number;
  currency: "USD";
  reason: string;
}

export interface PaymentExecutionResult {
  status: ExecutionStatus;
  provider_reference?: string;
  provider: string;
  mode: "simulator" | "stripe_test";
  summary: string;
}

export interface EvaluateInput {
  request_id: string;
  action_type: "payment.create";
  resource: { merchant_id: string };
  parameters: { amount_minor: number; currency: string; reason: string };
  grant_id: string;
  idempotency_key: string;
}

async function simulatedPaymentExecutor(input: PaymentExecutionInput): Promise<PaymentExecutionResult> {
  return {
    status: "completed",
    provider_reference: `pay_sbx_${input.actionId.slice(-4)}_${Date.now().toString(36)}`,
    provider: "Tessyr simulator",
    mode: "simulator",
    summary: `Simulated payment completed for ${formatMoney(input.amountMinor)}. No funds moved.`
  };
}

interface Grant {
  id: string;
  version: number;
  status: "active" | "revoked";
  expires_at: string;
  action_type: "payment.create";
  currency: "USD";
  auto_allow_cap_minor: number;
  absolute_cap_minor: number;
  merchant_allowlist: string[];
  approval_expires_in_seconds: number;
}

interface ActionRecord extends EvaluateInput {
  id: string;
  hash: string;
  created_at: string;
  decision: Decision;
  reason_codes: string[];
  status: "ready_to_execute" | "denied" | "pending_approval" | "completed";
  receipt_id: string;
  approval_id?: string;
  execution: { status: ExecutionStatus; provider_reference?: string };
}

interface ApprovalRecord {
  id: string;
  action_id: string;
  action_hash: string;
  status: "pending" | "approved" | "denied" | "expired" | "cancelled_by_revocation";
  expires_at: string;
  resolved_at?: string;
  approver?: string;
}

interface ReceiptEvent {
  id: string;
  type: string;
  at: string;
  summary: string;
  hash: string;
  previous_hash: string | null;
  data: Record<string, string | number | null>;
}

interface Receipt {
  id: string;
  action_id: string;
  created_at: string;
  events: ReceiptEvent[];
}

interface PersistedState {
  grant: Grant;
  actions: ActionRecord[];
  approvals: ApprovalRecord[];
  receipts: Receipt[];
  idempotency: [string, { actionId: string; hash: string }][];
  sequence: number;
  lastEventHash: string | null;
}

export class DomainError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`)
    .join(",")}}`;
}

function hash(value: unknown): string {
  return `sha256:${createHash("sha256").update(canonicalize(value)).digest("hex")}`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasExactlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const present = Object.keys(value);
  return present.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function isIdentifier(value: unknown, maxLength = 128): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maxLength && /^[A-Za-z0-9_:-]+$/.test(value);
}

function isBoundedText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

function isoAfter(seconds: number): string {
  return new Date(Date.now() + seconds * 1000).toISOString();
}

function formatMoney(amountMinor: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amountMinor / 100);
}

const merchants: Record<string, string> = {
  mrc_confhall: "ConfHall",
  mrc_acme_hosting: "Acme Hosting",
  mrc_new_vendor: "New vendor"
};

export class TessyrDomain {
  private readonly dataPath?: string;
  private grant!: Grant;
  private readonly actions = new Map<string, ActionRecord>();
  private readonly approvals = new Map<string, ApprovalRecord>();
  private readonly receipts = new Map<string, Receipt>();
  private readonly idempotency = new Map<string, { actionId: string; hash: string }>();
  private sequence = 0;
  private lastEventHash: string | null = null;

  constructor(dataPath?: string) {
    this.dataPath = dataPath;
    if (dataPath && existsSync(dataPath)) {
      this.restore(dataPath);
    } else {
      this.grant = this.newGrant();
      this.persist();
    }
  }

  private restore(dataPath: string): void {
    const state = JSON.parse(readFileSync(dataPath, "utf8")) as PersistedState;
    if (!state?.grant || !Array.isArray(state.actions) || !Array.isArray(state.approvals) || !Array.isArray(state.receipts) || !Array.isArray(state.idempotency) || !Number.isSafeInteger(state.sequence)) {
      throw new Error("Tessyr state file is malformed. Restore from a known-good backup or reset the local Action Lab.");
    }
    this.verifyLedger(state.receipts, state.lastEventHash);
    this.grant = state.grant;
    for (const action of state.actions) this.actions.set(action.id, action);
    for (const approval of state.approvals) this.approvals.set(approval.id, approval);
    for (const receipt of state.receipts) this.receipts.set(receipt.id, receipt);
    for (const [key, value] of state.idempotency) this.idempotency.set(key, value);
    this.sequence = state.sequence;
    this.lastEventHash = state.lastEventHash;
  }

  private verifyLedger(receipts: Receipt[], expectedLastEventHash: string | null): void {
    const events = receipts
      .flatMap((receipt) => receipt.events)
      .sort((left, right) => Number(left.id.slice(4)) - Number(right.id.slice(4)));
    let previousHash: string | null = null;
    for (const event of events) {
      const calculatedHash = hash({
        id: event.id,
        type: event.type,
        at: event.at,
        summary: event.summary,
        data: event.data,
        previous_hash: event.previous_hash
      });
      if (event.previous_hash !== previousHash || event.hash !== calculatedHash) {
        throw new Error("Tessyr receipt ledger integrity check failed. Do not execute protected actions until the local state is reset or restored.");
      }
      previousHash = event.hash;
    }
    if (previousHash !== expectedLastEventHash) {
      throw new Error("Tessyr receipt ledger root does not match the recorded state.");
    }
  }

  private persist(): void {
    if (!this.dataPath) return;
    const state: PersistedState = {
      grant: this.grant,
      actions: [...this.actions.values()],
      approvals: [...this.approvals.values()],
      receipts: [...this.receipts.values()],
      idempotency: [...this.idempotency.entries()],
      sequence: this.sequence,
      lastEventHash: this.lastEventHash
    };
    try {
      mkdirSync(dirname(this.dataPath), { recursive: true, mode: 0o700 });
      const temporaryPath = `${this.dataPath}.tmp`;
      writeFileSync(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
      renameSync(temporaryPath, this.dataPath);
    } catch (error) {
      throw new DomainError("RECEIPT_UNAVAILABLE", 503, "Tessyr could not durably record that decision. The protected action was not executed.");
    }
  }

  private newGrant(): Grant {
    return {
      id: "grn_procurement_demo",
      version: 1,
      status: "active",
      expires_at: isoAfter(60 * 60 * 24 * 4),
      action_type: "payment.create",
      currency: "USD",
      auto_allow_cap_minor: 100_000,
      absolute_cap_minor: 250_000,
      merchant_allowlist: ["mrc_confhall", "mrc_acme_hosting"],
      approval_expires_in_seconds: 60 * 30
    };
  }

  reset(): void {
    this.actions.clear();
    this.approvals.clear();
    this.receipts.clear();
    this.idempotency.clear();
    this.sequence = 0;
    this.lastEventHash = null;
    this.grant = this.newGrant();
    this.persist();
  }

  private nextId(prefix: string): string {
    this.sequence += 1;
    return `${prefix}_${String(this.sequence).padStart(4, "0")}`;
  }

  private append(receiptId: string, type: string, summary: string, data: ReceiptEvent["data"]): void {
    const receipt = this.receipts.get(receiptId);
    if (!receipt) throw new DomainError("RECEIPT_UNAVAILABLE", 503, "Receipt storage is unavailable.");
    const at = new Date().toISOString();
    const id = this.nextId("evt");
    const previous_hash = this.lastEventHash;
    const eventHash = hash({ id, type, at, summary, data, previous_hash });
    const event: ReceiptEvent = { id, type, at, summary, data, previous_hash, hash: eventHash };
    receipt.events.push(event);
    this.lastEventHash = eventHash;
  }

  private validate(input: unknown): asserts input is EvaluateInput {
    if (!isPlainRecord(input) || !hasExactlyKeys(input, ["request_id", "action_type", "resource", "parameters", "grant_id", "idempotency_key"])) {
      throw new DomainError("INVALID_ACTION_SCHEMA", 400, "Action requests must contain only the documented payment fields.");
    }
    if (input.action_type !== "payment.create" || !isPlainRecord(input.resource) || !hasExactlyKeys(input.resource, ["merchant_id"]) || !isIdentifier(input.resource.merchant_id, 80)) {
      throw new DomainError("INVALID_ACTION_SCHEMA", 400, "A payment action and merchant are required.");
    }
    const parameters = input.parameters;
    if (!isPlainRecord(parameters) || !hasExactlyKeys(parameters, ["amount_minor", "currency", "reason"]) || typeof parameters.amount_minor !== "number" || !Number.isSafeInteger(parameters.amount_minor) || parameters.amount_minor <= 0) {
      throw new DomainError("INVALID_ACTION_SCHEMA", 400, "Amount must be a positive integer in minor units.");
    }
    if (parameters.currency !== "USD" || !isBoundedText(parameters.reason, 500)) {
      throw new DomainError("INVALID_ACTION_SCHEMA", 400, "USD currency and a payment reason are required.");
    }
    if (!isIdentifier(input.idempotency_key, 160) || !isIdentifier(input.request_id, 128) || input.grant_id !== this.grant.id) {
      throw new DomainError("INVALID_ACTION_SCHEMA", 400, "Request, grant, and idempotency identifiers are required.");
    }
  }

  evaluate(input: EvaluateInput): ActionRecord {
    this.validate(input);
    const normalized: EvaluateInput = {
      request_id: input.request_id.trim(),
      action_type: input.action_type,
      resource: { merchant_id: input.resource.merchant_id.trim() },
      parameters: { amount_minor: input.parameters.amount_minor, currency: input.parameters.currency, reason: input.parameters.reason.trim() },
      grant_id: input.grant_id.trim(),
      idempotency_key: input.idempotency_key.trim()
    };
    const actionHash = hash({
      action_type: normalized.action_type,
      resource: normalized.resource,
      parameters: normalized.parameters,
      grant_id: normalized.grant_id,
      idempotency_key: normalized.idempotency_key
    });
    const existing = this.idempotency.get(normalized.idempotency_key);
    if (existing) {
      if (existing.hash !== actionHash) {
        throw new DomainError("IDEMPOTENCY_CONFLICT", 409, "This idempotency key was already used for a different action.");
      }
      return this.mustAction(existing.actionId);
    }

    const id = this.nextId("act");
    const receipt_id = this.nextId("rct");
    const receipt: Receipt = { id: receipt_id, action_id: id, created_at: new Date().toISOString(), events: [] };
    this.receipts.set(receipt_id, receipt);
    const action: ActionRecord = {
      ...normalized,
      id,
      hash: actionHash,
      created_at: new Date().toISOString(),
      decision: "DENY",
      reason_codes: [],
      status: "denied",
      receipt_id,
      execution: { status: "not_started" }
    };
    this.append(receipt_id, "ACTION_RECEIVED", `Payment request received for ${this.merchantName(normalized.resource.merchant_id)}.`, {
      action_hash: actionHash,
      merchant_id: normalized.resource.merchant_id,
      amount_minor: normalized.parameters.amount_minor
    });

    const expired = new Date(this.grant.expires_at).getTime() <= Date.now();
    const knownMerchant = Boolean(merchants[normalized.resource.merchant_id]);
    const allowedMerchant = this.grant.merchant_allowlist.includes(normalized.resource.merchant_id);
    if (this.grant.status !== "active") {
      action.reason_codes = ["GRANT_REVOKED"];
    } else if (expired) {
      action.reason_codes = ["GRANT_EXPIRED"];
    } else if (!knownMerchant) {
      action.reason_codes = ["UNKNOWN_MERCHANT"];
    } else if (normalized.parameters.amount_minor > this.grant.absolute_cap_minor) {
      action.reason_codes = ["AMOUNT_EXCEEDS_ABSOLUTE_CAP"];
    } else if (!allowedMerchant || normalized.parameters.amount_minor > this.grant.auto_allow_cap_minor) {
      action.decision = "REQUIRE_APPROVAL";
      action.status = "pending_approval";
      action.reason_codes = !allowedMerchant ? ["APPROVAL_REQUIRED_NEW_MERCHANT"] : ["APPROVAL_REQUIRED_AMOUNT_EXCEEDED"];
      const approval: ApprovalRecord = {
        id: this.nextId("apr"),
        action_id: action.id,
        action_hash: action.hash,
        status: "pending",
        expires_at: isoAfter(this.grant.approval_expires_in_seconds)
      };
      action.approval_id = approval.id;
      this.approvals.set(approval.id, approval);
      this.append(receipt_id, "APPROVAL_REQUESTED", "Finance approval is required for this exact action.", {
        approval_id: approval.id,
        expires_at: approval.expires_at,
        action_hash: action.hash
      });
    } else {
      action.decision = "ALLOW";
      action.status = "ready_to_execute";
      action.reason_codes = ["WITHIN_GRANT", "MERCHANT_ALLOWLISTED"];
    }

    this.append(receipt_id, "DECISION_RECORDED", `${action.decision.replaceAll("_", " ")} — ${action.reason_codes[0]}.`, {
      decision: action.decision,
      reason: action.reason_codes[0],
      grant_version: this.grant.version
    });
    this.actions.set(id, action);
    this.idempotency.set(normalized.idempotency_key, { actionId: id, hash: actionHash });
    this.persist();
    return action;
  }

  resolveApproval(approvalId: string, outcome: ApprovalOutcome, approver = "Finance Lead"): ActionRecord {
    const approval = this.approvals.get(approvalId);
    if (!approval) throw new DomainError("APPROVAL_NOT_FOUND", 404, "Approval request was not found.");
    const action = this.mustAction(approval.action_id);
    if (approval.status !== "pending") throw new DomainError("APPROVAL_ALREADY_RESOLVED", 409, "This approval is no longer pending.");
    if (new Date(approval.expires_at).getTime() <= Date.now()) {
      approval.status = "expired";
      this.append(action.receipt_id, "APPROVAL_EXPIRED", "Approval expired before a decision was made.", { approval_id: approval.id, expires_at: approval.expires_at });
      this.persist();
      throw new DomainError("APPROVAL_EXPIRED", 410, "This approval has expired.");
    }
    if (this.grant.status !== "active" || action.hash !== approval.action_hash) {
      approval.status = "cancelled_by_revocation";
      this.append(action.receipt_id, "ACTION_INVALIDATED", "Approval is no longer valid for this action.", { approval_id: approval.id, action_hash: action.hash });
      this.persist();
      throw new DomainError("GRANT_REVOKED", 410, "Authority was revoked before approval.");
    }
    approval.approver = approver;
    approval.resolved_at = new Date().toISOString();
    if (outcome === "DENY") {
      approval.status = "denied";
      action.status = "denied";
      action.decision = "DENY";
      action.reason_codes = ["APPROVAL_DENIED"];
      this.append(action.receipt_id, "APPROVAL_RESOLVED", `${approver} denied the action.`, { approval_id: approval.id, outcome, action_hash: action.hash });
      this.persist();
      return action;
    }
    approval.status = "approved";
    action.status = "ready_to_execute";
    this.append(action.receipt_id, "APPROVAL_RESOLVED", `${approver} approved this exact action once.`, { approval_id: approval.id, outcome, action_hash: action.hash });
    this.persist();
    return action;
  }

  async execute(actionId: string, actionHash: string, idempotencyKey: string, executor: PaymentExecutor = simulatedPaymentExecutor): Promise<ActionRecord> {
    const action = this.mustAction(actionId);
    if (action.hash !== actionHash || action.idempotency_key !== idempotencyKey) {
      throw new DomainError("ACTION_HASH_MISMATCH", 409, "The action payload does not match the evaluated request.");
    }
    if (action.status === "completed") return action;
    if (this.grant.status !== "active" || new Date(this.grant.expires_at).getTime() <= Date.now()) {
      const reason = this.grant.status !== "active" ? "GRANT_REVOKED" : "GRANT_EXPIRED";
      action.status = "denied";
      action.decision = "DENY";
      action.reason_codes = [reason];
      this.append(action.receipt_id, "ACTION_INVALIDATED", "Grant was not active immediately before execution.", { action_id: action.id, grant_status: this.grant.status });
      this.persist();
      throw new DomainError(reason, 410, "Authority is no longer active.");
    }
    if (action.status === "pending_approval") throw new DomainError("ACTION_PENDING_APPROVAL", 423, "A human approval is still required.");
    if (action.status === "denied") throw new DomainError("ACTION_DENIED", 403, "This action was denied and cannot execute.");
    if (action.approval_id) {
      const approval = this.approvals.get(action.approval_id);
      if (!approval || approval.status !== "approved" || approval.action_hash !== action.hash) {
        throw new DomainError("APPROVAL_INVALID", 410, "A valid approval is required before execution.");
      }
      if (new Date(approval.expires_at).getTime() <= Date.now()) {
        action.status = "denied";
        action.decision = "DENY";
        action.reason_codes = ["APPROVAL_EXPIRED"];
        this.append(action.receipt_id, "APPROVAL_EXPIRED", "Approved action expired before execution.", { approval_id: approval.id, expires_at: approval.expires_at });
        this.persist();
        throw new DomainError("APPROVAL_EXPIRED", 410, "The approval expired before the protected action could run.");
      }
    }
    this.append(action.receipt_id, "EXECUTION_STARTED", "Payment adapter accepted the one-time execution authorization.", {
      action_id: action.id,
      idempotency_key: action.idempotency_key
    });
    this.persist();
    let result: PaymentExecutionResult;
    try {
      result = await executor({
        actionId: action.id,
        actionHash: action.hash,
        idempotencyKey: action.idempotency_key,
        merchantId: action.resource.merchant_id,
        merchantName: this.merchantName(action.resource.merchant_id),
        amountMinor: action.parameters.amount_minor,
        currency: "USD",
        reason: action.parameters.reason
      });
    } catch (error) {
      const summary = error instanceof Error ? error.message : "Payment provider failed before returning a result.";
      action.execution = { status: "failed" };
      action.status = "denied";
      action.decision = "DENY";
      action.reason_codes = ["PAYMENT_PROVIDER_FAILED"];
      this.append(action.receipt_id, "EXECUTION_RECORDED", summary, {
        provider: "Payment provider",
        provider_mode: "unknown",
        provider_reference: null,
        execution_status: action.execution.status
      });
      this.persist();
      if (error instanceof DomainError) throw error;
      throw new DomainError("PAYMENT_PROVIDER_FAILED", 502, summary);
    }
    action.execution = { status: result.status, provider_reference: result.provider_reference };
    if (result.status !== "completed") {
      action.status = "denied";
      action.decision = "DENY";
      action.reason_codes = ["PAYMENT_PROVIDER_FAILED"];
      this.append(action.receipt_id, "EXECUTION_RECORDED", result.summary, {
        provider: result.provider,
        provider_mode: result.mode,
        provider_reference: result.provider_reference ?? null,
        execution_status: action.execution.status
      });
      this.persist();
      throw new DomainError("PAYMENT_PROVIDER_FAILED", 502, result.summary);
    }
    action.status = "completed";
    this.append(action.receipt_id, "EXECUTION_RECORDED", result.summary, {
      provider: result.provider,
      provider_mode: result.mode,
      provider_reference: action.execution.provider_reference ?? null,
      execution_status: action.execution.status
    });
    this.persist();
    return action;
  }

  revokeGrant(): Grant {
    this.grant = { ...this.grant, status: "revoked", version: this.grant.version + 1 };
    for (const approval of this.approvals.values()) {
      if (approval.status !== "pending") continue;
      const action = this.mustAction(approval.action_id);
      approval.status = "cancelled_by_revocation";
      action.status = "denied";
      action.decision = "DENY";
      action.reason_codes = ["GRANT_REVOKED"];
      this.append(action.receipt_id, "ACTION_INVALIDATED", "Pending approval was cancelled because authority was revoked.", { approval_id: approval.id, grant_id: this.grant.id });
    }
    this.persist();
    return this.grant;
  }

  bootstrap(): Record<string, unknown> {
    return {
      workspace: { id: "wrk_tessyr_demo", name: "Tessyr demo", environment: "sandbox" },
      agent: { id: "agt_procurement", name: "Event Procurement Agent", owner: "Finance Ops", status: "Active" },
      grant: this.publicGrant(),
      merchants: Object.entries(merchants).map(([id, name]) => ({ id, name, approved: this.grant.merchant_allowlist.includes(id) }))
    };
  }

  agentContext(): Record<string, unknown> {
    return {
      agent: { id: "agt_procurement", name: "Event Procurement Agent", environment: "sandbox" },
      grant: this.publicGrant(),
      permitted_tools: ["tessyr_whoami", "tessyr_payment_create", "tessyr_action_status", "tessyr_receipt_get"],
      notice: "This is a sandbox payment environment. Stripe test mode may run when configured; live funds never move."
    };
  }

  dashboard(): Record<string, unknown> {
    const actions = [...this.actions.values()].sort((left, right) => right.created_at.localeCompare(left.created_at));
    const pending = [...this.approvals.values()].filter((approval) => approval.status === "pending");
    return {
      summary: {
        pending_approvals: pending.length,
        blocked_actions: actions.filter((action) => action.decision === "DENY").length,
        expiring_grants: this.grant.status === "active" ? 1 : 0,
        recent_actions: actions.length
      },
      recent_actions: actions.slice(0, 8).map((action) => this.publicAction(action)),
      attention: pending.map((approval) => this.publicApproval(approval))
    };
  }

  listApprovals(): unknown[] {
    return [...this.approvals.values()]
      .sort((left, right) => left.expires_at.localeCompare(right.expires_at))
      .map((approval) => this.publicApproval(approval));
  }

  listReceipts(): unknown[] {
    return [...this.receipts.values()]
      .sort((left, right) => right.created_at.localeCompare(left.created_at))
      .map((receipt) => this.publicReceipt(receipt));
  }

  getReceipt(receiptId: string): unknown {
    const receipt = this.receipts.get(receiptId);
    if (!receipt) throw new DomainError("RECEIPT_NOT_FOUND", 404, "Receipt was not found.");
    return this.publicReceipt(receipt);
  }

  getAction(actionId: string): unknown {
    return this.publicAction(this.mustAction(actionId));
  }

  publicAction(action: ActionRecord): Record<string, unknown> {
    return {
      id: action.id,
      action_hash: action.hash,
      action_type: action.action_type,
      merchant: { id: action.resource.merchant_id, name: this.merchantName(action.resource.merchant_id) },
      amount_minor: action.parameters.amount_minor,
      currency: "USD",
      reason: action.parameters.reason,
      decision: action.decision,
      reason_codes: action.reason_codes,
      status: action.status,
      receipt_id: action.receipt_id,
      approval_id: action.approval_id ?? null,
      execution: action.execution,
      created_at: action.created_at,
      idempotency_key: action.idempotency_key
    };
  }

  private publicApproval(approval: ApprovalRecord): Record<string, unknown> {
    const action = this.mustAction(approval.action_id);
    return {
      id: approval.id,
      status: approval.status,
      expires_at: approval.expires_at,
      resolved_at: approval.resolved_at ?? null,
      approver: approval.approver ?? null,
      action: this.publicAction(action)
    };
  }

  private publicReceipt(receipt: Receipt): Record<string, unknown> {
    const action = this.mustAction(receipt.action_id);
    return {
      id: receipt.id,
      created_at: receipt.created_at,
      action: this.publicAction(action),
      integrity: receipt.events.at(-1)?.hash ?? null,
      events: receipt.events
    };
  }

  publicGrant(): Record<string, unknown> {
    return {
      ...this.grant,
      auto_allow_cap_minor: this.grant.auto_allow_cap_minor,
      absolute_cap_minor: this.grant.absolute_cap_minor
    };
  }

  private mustAction(id: string): ActionRecord {
    const action = this.actions.get(id);
    if (!action) throw new DomainError("ACTION_NOT_FOUND", 404, "Action was not found.");
    return action;
  }

  private merchantName(id: string): string {
    return merchants[id] ?? "Unrecognized merchant";
  }
}
