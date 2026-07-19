import { useState } from "react";
import { api } from "../api";
import type { Action, Approval, Grant } from "../types";
import { StatusBadge } from "./StatusBadge";

interface ApprovalPanelProps {
  approval: Approval | null;
  grant: Grant;
  onResolved: (action: Action) => Promise<void>;
}

export function ApprovalPanel({ approval, grant, onResolved }: ApprovalPanelProps): React.JSX.Element {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!approval) return <section className="panel empty-panel" data-testid="approval-queue"><h2>Approvals</h2><p>No pending approvals. Tessyr lists actions here when a policy requires a human decision.</p></section>;
  const activeApproval = approval;
  const action = activeApproval.action;
  async function resolve(outcome: "APPROVE" | "DENY"): Promise<void> {
    setPending(true);
    setError(null);
    try {
      const resolved = await api.resolveApproval(activeApproval.id, outcome);
      await onResolved(resolved);
    } catch (caught) {
      setError((caught as { message?: string }).message ?? "Tessyr could not record that decision.");
    } finally {
      setPending(false);
    }
  }
  return <aside className="approval-panel" data-testid="approval-queue" aria-labelledby="approval-title">
    <div className="section-heading"><div><h2 id="approval-title">Exact action approval</h2><p className="section-subtitle">Bound to one action hash. It cannot be replayed for a different amount or merchant.</p></div><StatusBadge status={activeApproval.status} /></div>
    <p className="approval-sentence">Event Procurement Agent wants to pay <strong>${(action.amount_minor / 100).toFixed(2)}</strong> to <strong>{action.merchant.name}</strong>.</p>
    <dl className="impact-list"><div><dt>Business purpose</dt><dd>{action.reason}</dd></div><div><dt>Why it needs approval</dt><dd>{action.reason_codes[0].replaceAll("_", " ")}</dd></div><div><dt>Authority being exceeded</dt><dd>Grant <span className="mono">{grant.id}</span> permits automatic payments up to ${(grant.auto_allow_cap_minor / 100).toFixed(2)}.</dd></div><div><dt>Expires</dt><dd>{new Date(activeApproval.expires_at).toLocaleString()}</dd></div><div><dt>Action hash</dt><dd className="mono">{action.action_hash.slice(0, 22)}…</dd></div></dl>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="approval-actions"><button className="button button--approve" type="button" onClick={() => void resolve("APPROVE")} disabled={pending || activeApproval.status !== "pending"}>Approve once</button><button className="button button--danger" type="button" onClick={() => void resolve("DENY")} disabled={pending || activeApproval.status !== "pending"}>Deny action</button></div>
    <p className="helper">Approve once binds to this action hash and expires automatically. Changing the amount or merchant requires a new action.</p>
  </aside>;
}
