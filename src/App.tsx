import { useCallback, useEffect, useMemo, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { api } from "./api";
import { FallingPattern } from "@/components/ui/falling-pattern";
import { ActionLab } from "./components/ActionLab";
import { AgentAccess } from "./components/AgentAccess";
import { ApprovalPanel } from "./components/ApprovalPanel";
import { MetricCard } from "./components/MetricCard";
import { ReceiptTimeline } from "./components/ReceiptTimeline";
import { StatusBadge } from "./components/StatusBadge";
import { LandingPage } from "./components/LandingPage";
import type { Action, Approval, Bootstrap, Dashboard, PaymentProviderStatus, Receipt } from "./types";

type View = "overview" | "lab" | "approvals" | "receipts" | "authority" | "integrations" | "agent";
type Outcome = { decision?: Action["decision"]; message: string } | null;

const navigation: { id: View; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "lab", label: "Action Lab" },
  { id: "approvals", label: "Approvals" },
  { id: "receipts", label: "Receipts" },
  { id: "authority", label: "Authority" },
  { id: "integrations", label: "Integrations" },
  { id: "agent", label: "Agent access" }
];

function apiMessage(error: unknown): string {
  return (error as { message?: string }).message ?? "Tessyr could not load the current workspace state.";
}

export function App(): React.JSX.Element {
  const [route, setRoute] = useState<"landing" | "console">(() => window.location.hash === "#console" ? "console" : "landing");

  useEffect(() => {
    const updateRoute = () => setRoute(window.location.hash === "#console" ? "console" : "landing");
    window.addEventListener("hashchange", updateRoute);
    return () => window.removeEventListener("hashchange", updateRoute);
  }, []);

  if (route === "landing") return <LandingPage />;
  return <AuthorityConsole />;
}

function AuthorityConsole(): React.JSX.Element {
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [paymentProvider, setPaymentProvider] = useState<PaymentProviderStatus | null>(null);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [view, setView] = useState<View>("overview");
  const [selectedApprovalId, setSelectedApprovalId] = useState<string | null>(null);
  const [selectedReceiptId, setSelectedReceiptId] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("Loading Tessyr demo workspace.");
  const [outcome, setOutcome] = useState<Outcome>(null);
  const reduceMotion = useReducedMotion();
  const backdrop = <FallingPattern className="app-backdrop" color="#38c98a" backgroundColor="#05090c" duration={reduceMotion ? 100000 : 95} blurIntensity="0.4rem" density={2} />;

  const refresh = useCallback(async () => {
    const [nextBootstrap, nextDashboard, nextApprovals, nextReceipts, nextPaymentProvider] = await Promise.all([api.bootstrap(), api.dashboard(), api.approvals(), api.receipts(), api.paymentProvider()]);
    setBootstrap(nextBootstrap);
    setDashboard(nextDashboard);
    setPaymentProvider(nextPaymentProvider);
    setApprovals(nextApprovals.approvals);
    setReceipts(nextReceipts.receipts);
    setSelectedApprovalId((current) => current && nextApprovals.approvals.some((approval) => approval.id === current) ? current : nextApprovals.approvals.find((approval) => approval.status === "pending")?.id ?? null);
    setSelectedReceiptId((current) => current && nextReceipts.receipts.some((receipt) => receipt.id === current) ? current : nextReceipts.receipts[0]?.id ?? null);
  }, []);

  useEffect(() => {
    void refresh().catch((caught) => setError(apiMessage(caught))).finally(() => setBusy(false));
  }, [refresh]);

  const selectedApproval = useMemo(() => approvals.find((approval) => approval.id === selectedApprovalId) ?? approvals.find((approval) => approval.status === "pending") ?? null, [approvals, selectedApprovalId]);
  const selectedReceipt = useMemo(() => receipts.find((receipt) => receipt.id === selectedReceiptId) ?? receipts[0] ?? null, [receipts, selectedReceiptId]);

  async function afterAction(action: Action): Promise<void> {
    try {
      const finalAction = action.decision === "ALLOW" && action.status === "ready_to_execute" ? await api.execute(action) : action;
      await refresh();
      setSelectedReceiptId(finalAction.receipt_id);
      const executionLabel = paymentProvider?.mode === "stripe_test" ? "sent to Stripe test mode" : "simulated once";
      const message = finalAction.decision === "ALLOW" ? `Payment was allowed and ${executionLabel}. Receipt updated.` : finalAction.decision === "REQUIRE_APPROVAL" ? "Payment needs a finance approval. The provider was not called." : "Payment was blocked. The provider was not called.";
      setAnnouncement(message);
      setOutcome({ decision: finalAction.decision, message });
      setView(finalAction.decision === "REQUIRE_APPROVAL" ? "approvals" : "receipts");
    } catch (caught) {
      setError(apiMessage(caught));
    }
  }

  async function afterApproval(action: Action): Promise<void> {
    try {
      const finalAction = action.status === "ready_to_execute" ? await api.execute(action) : action;
      await refresh();
      setSelectedReceiptId(finalAction.receipt_id);
      const executionLabel = paymentProvider?.mode === "stripe_test" ? "sent to Stripe test mode" : "simulated once";
      const message = finalAction.status === "completed" ? `Exact action approved and ${executionLabel}.` : "Approval decision recorded. No tool call was made.";
      setAnnouncement(message);
      setOutcome({ decision: finalAction.decision, message });
      setView("receipts");
    } catch (caught) {
      setError(apiMessage(caught));
    }
  }

  async function reset(): Promise<void> {
    setBusy(true);
    try {
      await api.reset();
      await refresh();
      setAnnouncement("Action Lab reset. The default grant is active again.");
      setOutcome({ message: "Action Lab reset. The default grant is active again." });
      setView("lab");
    } catch (caught) {
      setError(apiMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(): Promise<void> {
    if (!bootstrap || !window.confirm("Revoke the demo grant? Future payments and pending approvals will be blocked.")) return;
    try {
      await api.revoke(bootstrap.grant.id);
      await refresh();
      setAnnouncement("Authority revoked. Future protected actions fail closed.");
      setOutcome({ decision: "DENY", message: "Authority revoked. Future protected actions fail closed." });
    } catch (caught) {
      setError(apiMessage(caught));
    }
  }

  if (busy && !bootstrap) return <div className="app-root">{backdrop}<main className="loading-state" aria-busy="true"><p className="loading-kicker">Tessyr</p><h1>Loading authority workspace…</h1></main></div>;
  if (error && !bootstrap) return <div className="app-root">{backdrop}<main className="loading-state"><p className="loading-kicker">Evaluation unavailable</p><h1>We could not load the workspace safely.</h1><p>{error}</p><button className="button" onClick={() => void refresh()}>Try again</button></main></div>;
  if (!bootstrap || !dashboard) return <div className="app-root">{backdrop}<main className="loading-state"><h1>Workspace unavailable</h1></main></div>;

  return <div className="app-root">{backdrop}<div className="app-shell">
    <a className="skip-link" href="#content">Skip to content</a>
    <aside className="sidebar" aria-label="Primary navigation">
      <div className="brand"><span aria-hidden="true">T</span><div><strong>Tessyr</strong><small>Authority console</small></div></div>
      <div className="environment"><span>Sandbox</span><small>No funds move</small></div>
      <nav>{navigation.map((item) => <button key={item.id} className={view === item.id ? "nav-item nav-item--active" : "nav-item"} type="button" onClick={() => setView(item.id)}>{item.label}{item.id === "approvals" && dashboard.summary.pending_approvals > 0 ? <b>{dashboard.summary.pending_approvals}</b> : null}</button>)}</nav>
      <div className="sidebar-footer"><p>Signed decision chain</p><code>wrk_tessyr_demo</code></div>
    </aside>
    <main id="content" className="content">
      <header className="topbar"><div><p className="topbar-context">{bootstrap.workspace.name} · {bootstrap.workspace.environment}</p><h1>{view === "overview" ? "Keep agent actions inside their authority." : navigation.find((item) => item.id === view)?.label}</h1></div><div className="agent-pill"><span className="agent-dot" aria-hidden="true" /><div><strong>{bootstrap.agent.name}</strong><small>{bootstrap.agent.owner}</small></div></div></header>
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
      {error && <div className="error-banner" role="alert"><p>{error}</p><button type="button" onClick={() => setError(null)} aria-label="Dismiss error">Dismiss</button></div>}
      {outcome && <section className="outcome-banner" aria-live="polite">{outcome.decision && <StatusBadge decision={outcome.decision} />}<p>{outcome.message}</p><button type="button" onClick={() => setOutcome(null)} aria-label="Dismiss outcome">Dismiss</button></section>}
      {view === "overview" && <Overview dashboard={dashboard} receipts={receipts} onOpenApproval={(id) => { setSelectedApprovalId(id); setView("approvals"); }} onOpenReceipt={(id) => { setSelectedReceiptId(id); setView("receipts"); }} />}
      {view === "lab" && <ActionLab bootstrap={bootstrap} onAction={afterAction} onReset={reset} />}
      {view === "approvals" && <ApprovalsView approvals={approvals} grant={bootstrap.grant} selectedApproval={selectedApproval} onSelect={setSelectedApprovalId} onResolved={afterApproval} />}
      {view === "receipts" && <ReceiptsView receipts={receipts} selectedReceipt={selectedReceipt} onSelect={setSelectedReceiptId} />}
      {view === "authority" && <AuthorityView bootstrap={bootstrap} onRevoke={revoke} />}
      {view === "integrations" && <IntegrationsView paymentProvider={paymentProvider} />}
      {view === "agent" && <AgentAccess workspacePath="/absolute/path/to/Tessyr" />}
    </main>
  </div></div>;
}

function IntegrationsView({ paymentProvider }: { paymentProvider: PaymentProviderStatus | null }): React.JSX.Element {
  return <div className="integrations-layout">
    <section className="panel integration-card">
      <div className="section-heading">
        <div>
          <h2>{paymentProvider?.provider === "stripe" ? "Stripe test mode" : "Built-in simulator"}</h2>
          <p className="section-subtitle">Payment provider · the secret key never leaves the server.</p>
        </div>
        <StatusBadge status={paymentProvider?.ready ? "active" : "revoked"} />
      </div>
      <p className="authority-summary">{paymentProvider?.message ?? "Loading provider status."}</p>
      <dl className="authority-details">
        <div><dt>Execution mode</dt><dd>{paymentProvider?.mode === "stripe_test" ? "Stripe test PaymentIntents" : "Local simulator"}</dd></div>
        <div><dt>Status</dt><dd>{paymentProvider?.ready ? "Ready" : "Needs configuration"}</dd></div>
        <div><dt>Test payment method</dt><dd>{paymentProvider?.payment_method ?? "Not connected"}</dd></div>
        <div><dt>Credential exposure</dt><dd>Server only</dd></div>
      </dl>
    </section>
    <aside className="policy-note">
      <h3 className="note-title">Stripe setup</h3>
      <ol>
        <li>Set <code>STRIPE_SECRET_KEY=sk_test_...</code> in the API environment.</li>
        <li>Optionally set <code>STRIPE_TEST_PAYMENT_METHOD</code>; default is <code>pm_card_visa</code>.</li>
        <li>Run the Action Lab. Allowed actions create one idempotent Stripe test PaymentIntent.</li>
      </ol>
    </aside>
  </div>;
}

interface OverviewProps {
  dashboard: Dashboard;
  receipts: Receipt[];
  onOpenApproval: (id: string) => void;
  onOpenReceipt: (id: string) => void;
}

function Overview({ dashboard, receipts, onOpenApproval, onOpenReceipt }: OverviewProps): React.JSX.Element {
  return <>
    <section className="metric-grid" aria-label="Workspace health"><MetricCard label="Pending approvals" value={dashboard.summary.pending_approvals} hint="Actions waiting for a human" /><MetricCard label="Blocked actions" value={dashboard.summary.blocked_actions} hint="Protected tools never called" /><MetricCard label="Active authority" value={dashboard.summary.expiring_grants} hint="Grant expires in four days" /><MetricCard label="Evaluated actions" value={dashboard.summary.recent_actions} hint="In this Action Lab session" /></section>
    <section className="overview-grid"><section className="panel"><div className="section-heading"><div><h2>Needs a human decision</h2><p className="section-subtitle">Exceptions Tessyr held before any tool call.</p></div></div>{dashboard.attention.length ? <ul className="attention-list">{dashboard.attention.map((approval) => <li key={approval.id}><div><StatusBadge status={approval.status} /><strong>{approval.action.merchant.name} · ${(approval.action.amount_minor / 100).toFixed(2)}</strong><p>{approval.action.reason}</p></div><button className="button button--secondary" type="button" onClick={() => onOpenApproval(approval.id)}>Review</button></li>)}</ul> : <p className="empty-copy">Nothing needs attention. Tessyr will surface exceptions here.</p>}</section><section className="panel"><div className="section-heading"><div><h2>Recent decisions</h2><p className="section-subtitle">Every evaluation, auditable by default.</p></div></div>{receipts.length ? <ul className="receipt-list">{receipts.slice(0, 4).map((receipt) => <li key={receipt.id}><button type="button" onClick={() => onOpenReceipt(receipt.id)}><StatusBadge decision={receipt.action.decision} status={receipt.action.status} /><span><strong>{receipt.action.merchant.name} · ${(receipt.action.amount_minor / 100).toFixed(2)}</strong><small>{new Date(receipt.created_at).toLocaleString()}</small></span><span aria-hidden="true">→</span></button></li>)}</ul> : <p className="empty-copy">No receipts yet. Run the Action Lab to test policy enforcement.</p>}</section></section>
  </>;
}

interface ApprovalsViewProps {
  approvals: Approval[];
  grant: Bootstrap["grant"];
  selectedApproval: Approval | null;
  onSelect: (id: string) => void;
  onResolved: (action: Action) => Promise<void>;
}

function ApprovalsView({ approvals, grant, selectedApproval, onSelect, onResolved }: ApprovalsViewProps): React.JSX.Element {
  return <div className="split-view"><section className="panel queue-panel"><h2>Approvals inbox</h2>{approvals.length ? <ul className="queue-list">{approvals.map((approval) => <li key={approval.id}><button type="button" className={approval.id === selectedApproval?.id ? "queue-row queue-row--active" : "queue-row"} onClick={() => onSelect(approval.id)}><StatusBadge status={approval.status} /><span><strong>{approval.action.merchant.name} · ${(approval.action.amount_minor / 100).toFixed(2)}</strong><small>Expires {new Date(approval.expires_at).toLocaleTimeString()}</small></span></button></li>)}</ul> : <p className="empty-copy">No approval records yet.</p>}</section><ApprovalPanel approval={selectedApproval} grant={grant} onResolved={onResolved} /></div>;
}

interface ReceiptsViewProps {
  receipts: Receipt[];
  selectedReceipt: Receipt | null;
  onSelect: (id: string) => void;
}

function ReceiptsView({ receipts, selectedReceipt, onSelect }: ReceiptsViewProps): React.JSX.Element {
  return <div className="split-view"><section className="panel queue-panel"><h2>Receipts</h2>{receipts.length ? <ul className="queue-list">{receipts.map((receipt) => <li key={receipt.id}><button type="button" className={receipt.id === selectedReceipt?.id ? "queue-row queue-row--active" : "queue-row"} onClick={() => onSelect(receipt.id)}><StatusBadge decision={receipt.action.decision} status={receipt.action.status} /><span><strong>{receipt.action.merchant.name}</strong><small>{receipt.id}</small></span></button></li>)}</ul> : <p className="empty-copy">No audit events yet.</p>}</section><ReceiptTimeline receipt={selectedReceipt} /></div>;
}

interface AuthorityViewProps {
  bootstrap: Bootstrap;
  onRevoke: () => Promise<void>;
}

function AuthorityView({ bootstrap, onRevoke }: AuthorityViewProps): React.JSX.Element {
  const grant = bootstrap.grant;
  return <div className="authority-layout"><section className="panel authority-card"><div className="section-heading"><div><h2>Event Procurement Agent</h2><p className="section-subtitle">Scoped grant · {grant.id}</p></div><StatusBadge status={grant.status} /></div><p className="authority-summary">May create simulated USD payments for approved event vendors. Routine payments execute below ${(grant.auto_allow_cap_minor / 100).toFixed(0)}; higher requests need Finance approval before the ${(grant.absolute_cap_minor / 100).toFixed(0)} hard limit.</p><dl className="authority-details"><div><dt>Automatic limit</dt><dd>${(grant.auto_allow_cap_minor / 100).toFixed(2)}</dd></div><div><dt>Absolute limit</dt><dd>${(grant.absolute_cap_minor / 100).toFixed(2)}</dd></div><div><dt>Approved merchants</dt><dd>{bootstrap.merchants.filter((merchant) => merchant.approved).map((merchant) => merchant.name).join(", ")}</dd></div><div><dt>Expires</dt><dd>{new Date(grant.expires_at).toLocaleString()}</dd></div></dl><button className="button button--danger" type="button" onClick={() => void onRevoke()} disabled={grant.status === "revoked"}>{grant.status === "revoked" ? "Authority revoked" : "Revoke authority"}</button></section><aside className="policy-note"><h3 className="note-title">Policy order</h3><ol><li>Validate request and active grant.</li><li>Apply merchant and monetary constraints.</li><li>Require an exact approval when configured.</li><li>Execute once and record immutable evidence.</li></ol></aside></div>;
}
