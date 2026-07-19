import { useState, type FormEvent } from "react";
import { api } from "../api";
import type { Action, Bootstrap } from "../types";
import { StatusBadge } from "./StatusBadge";

interface ActionLabProps {
  bootstrap: Bootstrap;
  onAction: (action: Action) => Promise<void>;
  onReset: () => Promise<void>;
}

function requestId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

export function ActionLab({ bootstrap, onAction, onReset }: ActionLabProps): React.JSX.Element {
  const [amount, setAmount] = useState("950.00");
  const [merchant, setMerchant] = useState("mrc_confhall");
  const [reason, setReason] = useState("Developer conference sponsorship");
  const [notice, setNotice] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const parsed = Number(amount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError("Enter a payment amount greater than zero.");
      return;
    }
    if (!reason.trim()) {
      setError("Enter a reason for this payment.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const action = await api.evaluate({
        request_id: requestId(),
        action_type: "payment.create",
        resource: { merchant_id: merchant },
        parameters: { amount_minor: Math.round(parsed * 100), currency: "USD", reason: reason.trim() },
        grant_id: bootstrap.grant.id,
        idempotency_key: requestId()
      });
      setNotice(action);
      await onAction(action);
    } catch (caught) {
      setError((caught as { message?: string }).message ?? "Tessyr could not evaluate this action.");
    } finally {
      setPending(false);
    }
  }

  return <section className="panel action-lab" aria-labelledby="action-lab-title">
    <div className="section-heading">
      <div>
        <h2 id="action-lab-title">Test a protected payment</h2>
        <p className="section-subtitle">Submit a request the way an agent would — Tessyr evaluates it before anything runs.</p>
      </div>
      <button className="button button--secondary" type="button" onClick={() => void onReset()} disabled={pending}>Reset demo</button>
    </div>
    <p className="callout">Allowed actions use Stripe test mode when configured, otherwise the built-in simulator runs.</p>
    <form onSubmit={submit} noValidate>
      <div className="form-grid">
        <label htmlFor="payment-amount">
          Amount (USD)
          <input id="payment-amount" data-testid="amount-input" inputMode="decimal" type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} disabled={pending} required aria-invalid={Boolean(error && (!Number(amount) || Number(amount) <= 0))} aria-describedby={error ? "payment-error" : undefined} />
        </label>
        <label htmlFor="payment-merchant">
          Merchant
          <select id="payment-merchant" data-testid="merchant-select" value={merchant} onChange={(event) => setMerchant(event.target.value)} disabled={pending}>
            {bootstrap.merchants.map((item) => <option key={item.id} value={item.id}>{item.name}{item.approved ? " — approved" : " — review required"}</option>)}
          </select>
        </label>
      </div>
      <label htmlFor="payment-reason">
        Reason
        <textarea id="payment-reason" data-testid="reason-input" value={reason} onChange={(event) => setReason(event.target.value)} rows={3} disabled={pending} required aria-invalid={Boolean(error && !reason.trim())} aria-describedby={error ? "payment-error" : undefined} />
      </label>
      {error && <p id="payment-error" className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><button data-testid="evaluate-action" className="button" type="submit" disabled={pending}>{pending ? "Evaluating…" : "Evaluate payment"}</button></div>
    </form>
    {notice && <div className="outcome" role="status">
      <StatusBadge decision={notice.decision} status={notice.status} />
      <div><strong>{notice.merchant.name} · ${(notice.amount_minor / 100).toFixed(2)}</strong><p>{notice.reason_codes[0].replaceAll("_", " ")}. {notice.decision === "ALLOW" ? "The provider executed it once." : notice.decision === "REQUIRE_APPROVAL" ? "It is waiting in the approval queue." : "The provider was not called."}</p></div>
    </div>}
  </section>;
}
