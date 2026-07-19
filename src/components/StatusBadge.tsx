import type { Decision } from "../types";

interface StatusBadgeProps {
  decision?: Decision;
  status?: string;
}

const labels: Record<string, string> = {
  ALLOW: "Allowed",
  DENY: "Blocked",
  REQUIRE_APPROVAL: "Needs approval",
  pending: "Needs approval",
  approved: "Approved once",
  denied: "Denied",
  expired: "Expired",
  cancelled_by_revocation: "Authority revoked",
  completed: "Completed",
  ready_to_execute: "Ready to execute",
  pending_approval: "Needs approval",
  revoked: "Authority revoked",
  active: "Active",
  unknown: "Execution unknown"
};

export function StatusBadge({ decision, status }: StatusBadgeProps): React.JSX.Element {
  const value = status === "completed" || status === "unknown" ? status : decision ?? status ?? "unknown";
  const tone = value === "ALLOW" || value === "completed" || value === "approved" || value === "active"
    ? "good"
    : value === "REQUIRE_APPROVAL" || value === "pending" || value === "pending_approval"
      ? "warning"
      : value === "DENY" || value === "denied" || value === "revoked" || value === "cancelled_by_revocation"
        ? "danger"
        : "neutral";
  return <span className={`status-badge status-badge--${tone}`}><span aria-hidden="true" />{labels[value] ?? value.replaceAll("_", " ")}</span>;
}
