import type { Receipt } from "../types";
import { StatusBadge } from "./StatusBadge";

interface ReceiptTimelineProps {
  receipt: Receipt | null;
}

export function ReceiptTimeline({ receipt }: ReceiptTimelineProps): React.JSX.Element {
  if (!receipt) return <section className="panel empty-panel" data-testid="receipt-timeline"><h2>Receipts</h2><p>Run an Action Lab scenario to create the first signed receipt timeline.</p></section>;
  const selectedReceipt = receipt;
  function exportJson(): void {
    const blob = new Blob([`${JSON.stringify(selectedReceipt, null, 2)}\n`], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${selectedReceipt.id}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function copyReceiptId(): Promise<void> {
    await navigator.clipboard?.writeText(selectedReceipt.id);
  }

  return <section className="receipt-panel" data-testid="receipt-timeline" aria-labelledby="receipt-title">
    <div className="section-heading"><div><h2 id="receipt-title">{receipt.action.merchant.name} · ${(receipt.action.amount_minor / 100).toFixed(2)}</h2><p className="section-subtitle">Signed, append-only evidence chain · {receipt.id}</p></div><StatusBadge decision={receipt.action.decision} status={receipt.action.status} /></div>
    <p className="receipt-summary">{receipt.action.status === "completed" ? "Allowed and completed in the simulator. No funds moved." : receipt.action.decision === "DENY" ? "Blocked before execution." : "Awaiting a bound human decision."}</p>
    <div className="receipt-actions"><button className="button button--secondary" type="button" onClick={() => void copyReceiptId()}>Copy receipt ID</button><button className="button button--secondary" type="button" onClick={exportJson}>Export JSON</button></div>
    <ol className="timeline">{receipt.events.map((event) => <li key={event.id}><span aria-hidden="true" /><div><strong>{event.type.replaceAll("_", " ")}</strong><p>{event.summary}</p><time>{new Date(event.at).toLocaleString()}</time><code>{event.hash.slice(0, 26)}…</code></div></li>)}</ol>
    <p className="integrity"><span>Integrity hash</span><code>{receipt.integrity ?? "Awaiting first event"}</code></p>
  </section>;
}
