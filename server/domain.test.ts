import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DomainError, TessyrDomain, type EvaluateInput } from "./domain.js";

function payment(overrides: Partial<EvaluateInput> = {}): EvaluateInput {
  return {
    request_id: "req_test_1",
    action_type: "payment.create",
    resource: { merchant_id: "mrc_confhall" },
    parameters: { amount_minor: 95_000, currency: "USD", reason: "Conference sponsorship" },
    grant_id: "grn_procurement_demo",
    idempotency_key: "payment-test-1",
    ...overrides
  };
}

test("allows and executes an in-scope payment exactly once", async () => {
  const domain = new TessyrDomain();
  const action = domain.evaluate(payment());
  assert.equal(action.decision, "ALLOW");
  const first = await domain.execute(action.id, action.hash, action.idempotency_key);
  const second = await domain.execute(action.id, action.hash, action.idempotency_key);
  assert.equal(first.execution.status, "completed");
  assert.equal(second.execution.provider_reference, first.execution.provider_reference);
});

test("requires an exact approval for a payment over the automatic cap", async () => {
  const domain = new TessyrDomain();
  const action = domain.evaluate(payment({ parameters: { amount_minor: 180_000, currency: "USD", reason: "Expanded sponsorship" }, idempotency_key: "payment-test-2" }));
  assert.equal(action.decision, "REQUIRE_APPROVAL");
  await assert.rejects(() => domain.execute(action.id, action.hash, action.idempotency_key), (error) => error instanceof DomainError && error.code === "ACTION_PENDING_APPROVAL");
  const approved = domain.resolveApproval(action.approval_id ?? "", "APPROVE");
  assert.equal((await domain.execute(approved.id, approved.hash, approved.idempotency_key)).status, "completed");
});

test("rejects a reused idempotency key with changed intent", () => {
  const domain = new TessyrDomain();
  domain.evaluate(payment());
  assert.throws(
    () => domain.evaluate(payment({ parameters: { amount_minor: 96_000, currency: "USD", reason: "Changed" } })),
    (error) => error instanceof DomainError && error.code === "IDEMPOTENCY_CONFLICT"
  );
});

test("rejects unrecognized fields at the action boundary", () => {
  const domain = new TessyrDomain();
  const invalid = { ...payment({ idempotency_key: "payment-extra-field" }), unexpected: "must not be persisted" };
  assert.throws(
    () => domain.evaluate(invalid as EvaluateInput),
    (error) => error instanceof DomainError && error.code === "INVALID_ACTION_SCHEMA"
  );
});

test("revocation blocks a previously approved action", async () => {
  const domain = new TessyrDomain();
  const action = domain.evaluate(payment({ parameters: { amount_minor: 180_000, currency: "USD", reason: "Expanded sponsorship" }, idempotency_key: "payment-test-4" }));
  domain.resolveApproval(action.approval_id ?? "", "APPROVE");
  domain.revokeGrant();
  await assert.rejects(() => domain.execute(action.id, action.hash, action.idempotency_key), (error) => error instanceof DomainError && error.code === "GRANT_REVOKED");
  const receipt = domain.getReceipt(action.receipt_id) as { events: { type: string }[] };
  assert.ok(receipt.events.some((event) => event.type === "ACTION_INVALIDATED"));
});

test("prevents execution after an approved action's one-time approval expires", async () => {
  const domain = new TessyrDomain();
  const action = domain.evaluate(payment({ parameters: { amount_minor: 180_000, currency: "USD", reason: "Expanded sponsorship" }, idempotency_key: "payment-test-expired" }));
  domain.resolveApproval(action.approval_id ?? "", "APPROVE");
  const approvals = domain as unknown as { approvals: Map<string, { expires_at: string }> };
  approvals.approvals.get(action.approval_id ?? "")!.expires_at = new Date(Date.now() - 1_000).toISOString();
  await assert.rejects(() => domain.execute(action.id, action.hash, action.idempotency_key), (error) => error instanceof DomainError && error.code === "APPROVAL_EXPIRED");
  const receipt = domain.getReceipt(action.receipt_id) as { events: { type: string }[] };
  assert.ok(receipt.events.some((event) => event.type === "APPROVAL_EXPIRED"));
});

test("persists evaluated actions and receipts across a local restart", () => {
  const directory = mkdtempSync(join(tmpdir(), "tessyr-domain-"));
  const statePath = join(directory, "state.json");
  try {
    const first = new TessyrDomain(statePath);
    const action = first.evaluate(payment({ idempotency_key: "payment-persistence-test" }));
    const restored = new TessyrDomain(statePath).getAction(action.id) as { action_hash: string; receipt_id: string };
    assert.equal(restored.action_hash, action.hash);
    assert.equal(restored.receipt_id, action.receipt_id);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("fails closed when a persisted receipt ledger was tampered with", () => {
  const directory = mkdtempSync(join(tmpdir(), "tessyr-domain-"));
  const statePath = join(directory, "state.json");
  try {
    const domain = new TessyrDomain(statePath);
    domain.evaluate(payment({ idempotency_key: "payment-integrity-test" }));
    const state = JSON.parse(readFileSync(statePath, "utf8")) as { receipts: { events: { summary: string }[] }[] };
    state.receipts[0].events[0].summary = "Tampered receipt event";
    writeFileSync(statePath, JSON.stringify(state));
    assert.throws(() => new TessyrDomain(statePath), /ledger integrity check failed/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
