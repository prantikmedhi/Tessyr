# Tessyr design specification

## 1. Product character

Tessyr is an authority console for AI agents. It helps a team answer a plain question before an agent changes something outside its own runtime: **is this exact action allowed?**

The interface should feel closer to a well-designed finance or security product than an AI chat application. It should be calm, legible, and decisive. It must never make a risky action look casual.

### Design principles

1. **Show the decision, then the reason.** The primary state is Allow, Needs approval, or Blocked. The supporting policy, scope, and evidence sit immediately below.
2. **Make impact visible before confirmation.** An approval screen must name the tool, target, amount or data scope, and the irreversible effect.
3. **Use plain language alongside technical detail.** "Payment exceeds the $1,000 limit" is the headline. The policy reference and request hash are available for engineers.
4. **Do not disguise uncertainty.** Missing merchant identity, expired grants, malformed intent, or unavailable policy evaluation must fail closed and explain why.
5. **Keep the system quiet when it is healthy.** The dashboard is not a stream of animated agent activity. It surfaces exceptions, approvals, and changes that require attention.
6. **Never use visual drama as a substitute for clarity.** No gradients, neon, glowing cards, robot illustrations, or chat bubbles.

## 2. Visual direction

### Palette

Use a light, paper-like workspace for everyday operations. Use a deep ink surface only for the signed receipt viewer and selected technical views.

| Token | Hex | Use |
|---|---:|---|
| `canvas` | `#F7F6F2` | Application background |
| `surface` | `#FFFFFF` | Cards, forms, tables |
| `ink` | `#171A22` | Primary text, dark panels |
| `muted` | `#6A707C` | Metadata, supporting copy |
| `line` | `#DEDCD6` | Borders and dividers |
| `indigo` | `#4F46E5` | Identity, links, primary action |
| `indigo-soft` | `#EEECFF` | Selected and informational states |
| `green` | `#16794B` | Allowed state only |
| `green-soft` | `#EAF6EF` | Allowed background |
| `amber` | `#A85E00` | Needs approval state |
| `amber-soft` | `#FFF3DF` | Approval background |
| `red` | `#B42318` | Blocked and destructive state |
| `red-soft` | `#FEECEB` | Blocked background |

Do not use lime or fluorescent green. Status colors are semantic, not decorative.

### Typography

Use a conservative, high-availability stack.

```css
--font-sans: Inter, Arial, Helvetica, sans-serif;
--font-mono: "SF Mono", "Roboto Mono", Consolas, "Courier New", monospace;
```

If Inter is unavailable, use Arial. Never depend on a font that is not bundled with the application.

| Role | Size / line height | Weight | Notes |
|---|---|---:|---|
| Page title | 32 / 38 | 650-700 | Sentence case |
| Section title | 20 / 26 | 650-700 | Sentence case |
| Card title | 15 / 21 | 600 | Keep short |
| Body | 14 / 21 | 400 | Default reading size |
| Metadata | 12 / 17 | 400-500 | Dates, hashes, source labels |
| Mono evidence | 12 / 18 | 400 | IDs, scopes, structured payload diffs |

Avoid all-caps except for tiny labels such as `POLICY VERSION` or `ACTION RECEIPT`.

### Layout and spacing

- Desktop content width: 1,280px maximum.
- Primary app shell: 248px sidebar, flexible content area, optional 340px evidence panel.
- Page padding: 32px desktop, 20px tablet, 16px mobile.
- Use an 8px spacing scale: 4, 8, 12, 16, 24, 32, 48, 64.
- Card radius: 10px. Inputs and buttons: 8px. Do not use oversized rounded "pill" cards.
- Shadows: none by default. A single subtle shadow is allowed for a modal or approval drawer only.

## 3. Information architecture

### Main navigation

| Area | Purpose |
|---|---|
| Overview | Exceptions, pending approvals, action volume, recent policy changes |
| Agents | Agent identities, owners, connected runtimes, status |
| Authority | Grants, delegated scopes, spend limits, expiry, revocation |
| Policies | Reusable policy rules, versions, simulation |
| Approvals | Human decisions waiting for action, decision history |
| Receipts | Searchable audit chain for requests, decisions, and execution results |
| Integrations | MCP servers, webhooks, tool adapters, secrets status |
| Settings | Workspace, people, roles, retention, notification rules |

Navigation uses nouns. Avoid vague labels such as "Control center" or "Command." The user should be able to predict where a task lives.

### Global search

Search supports agent name, owner, action ID, receipt ID, policy ID, tool, merchant, target domain, and date range. Results must show the object type and state before opening the detail page.

## 4. Core screens

### A. Overview

The overview is an operations page, not a marketing dashboard.

Top row:

- Pending approvals: count and oldest waiting time
- Blocked actions: count in selected time window
- Expiring grants: count within seven days
- Policy changes: count since last sign-in

Below the summary, show two columns:

- **Needs attention**: pending approval and policy errors, ordered by risk then age.
- **Recent decisions**: compact table with result, agent, action, policy, timestamp.

Do not show vanity charts for "agent productivity." A small 30-day action trend is acceptable if it helps capacity planning.

### B. Agent detail

Header contents:

```text
Invoice Agent
agent_01H...  |  Production  |  Owner: Finance Ops
Status: Active
```

Tabs:

- Activity
- Authority
- Policies
- Receipts
- Configuration

The activity tab shows an action timeline. Each row states the verb in plain language, the outcome, target, policy, and time. A compact filter for result, tool, and time range sits above the table.

### C. Authority grant editor

The grant editor is a structured form, not a freeform AI prompt.

Required sections:

1. **Who receives authority**: agent identity and owner.
2. **What it may do**: tool, verb, target constraints.
3. **Limit**: currency and monetary cap where relevant; rate and count limits where not.
4. **Time**: start time, expiry, recurring window if needed.
5. **Delegation**: disabled by default; maximum depth and approved delegate list when enabled.
6. **Approval rules**: threshold, named approver group, approval expiry.

The right rail provides a readable policy preview:

> Invoice Agent may issue refunds through Stripe to existing customers, up to $250 per refund, until 30 September 2026. Refunds above $100 require Finance Ops approval.

Below it, show generated policy syntax for developers. Never make users interpret code to understand a grant.

### D. Approval drawer

An approval is a focused, interruptive surface. Use a side drawer on desktop and a full-page flow on mobile.

Required visual order:

1. State badge: `Needs approval` in amber.
2. Clear action sentence: "Invoice Agent wants to refund $180 to Taylor Nguyen through Stripe."
3. Impact panel: amount, recipient, connected account, source order, refund reason, execution expiry.
4. Why it needs approval: policy summary and exact rule.
5. Evidence: request payload diff, originating task, recent related receipts.
6. Decision controls: Approve once, Deny, or Request changes.

`Approve once` must include the expiry and the action hash in its confirmation copy. Avoid a generic "Approve" that may look like broad permission.

### E. Receipt detail

Receipt detail is the forensic view. Use a vertical evidence chain:

```text
Intent received
  -> Policy evaluated
  -> Human approval issued (if needed)
  -> Tool executed
  -> Result recorded
```

Each event expands to show timestamp, actor, source, policy version, request hash, and signed event hash. Use monospace only inside the expanded evidence panel. Provide an `Export JSON` and `Copy receipt ID` action; a PDF export is optional after MVP.

### F. Policy simulation

The policy page includes a sandbox called **Test an action**. Users choose an agent and tool, enter sample parameters, then run a dry evaluation. The result must show the same Allow, Needs approval, or Blocked state that production would produce. It must clearly say `Simulation only. No tool was called.`

## 5. Status language

Use consistent terms everywhere.

| System state | User-facing label | Description |
|---|---|---|
| `ALLOW` | Allowed | The action meets an active grant and policy. |
| `APPROVAL_REQUIRED` | Needs approval | A named person must decide before the action expires. |
| `DENY` | Blocked | The action cannot proceed under current authority. |
| `ERROR` | Evaluation failed | Tessyr could not safely evaluate the action. The adapter must not execute it. |
| `REVOKED` | Authority revoked | A grant or approval was withdrawn before execution. |
| `EXPIRED` | Authority expired | The action was outside the permitted time window. |

Do not call blocked actions "failed" unless a technical error occurred. A policy block is a successful control.

## 6. Components

### Status badge

- 12px medium text, 6px horizontal and 3px vertical padding.
- Small colored dot plus text, never color alone.
- Do not use pulsating animation.

### Buttons

| Type | Style | Use |
|---|---|---|
| Primary | Indigo fill, white text | Save authority, create agent |
| Approve once | Green fill, white text | Exact approval only |
| Secondary | White fill, gray border | Cancel, preview, export |
| Danger | Red text with border | Revoke, deny, delete |

Button copy begins with a verb: `Create grant`, `Approve once`, `Deny action`, `Revoke authority`.

### Tables

- Use 44-52px row heights.
- Keep headers visible on long pages.
- Put the state in the first visible column.
- Offer a detail drawer from the row, not a crowded inline expansion.

### Empty states

No illustrations of robots. Use a simple line icon and a concrete next step.

Example:

> No pending approvals. Tessyr will list actions here when a policy requires a human decision.

## 7. Accessibility and responsiveness

- All text must meet WCAG AA contrast. Never rely on status color alone.
- Keyboard order follows visual order. The approval drawer traps focus while open.
- Every action receipt has a textual outcome and accessible timestamp.
- Destructive actions require a confirmation dialog with the object name.
- On mobile, move the evidence rail beneath the action summary. Do not hide the target, amount, or policy reason.
- Minimum tap target: 44px.

## 8. Empty, error, and adversarial states

The product must look trustworthy under pressure.

| Situation | UI response |
|---|---|
| Adapter unavailable | Show `Evaluation failed`. State that no tool call was made. Offer retry and incident details. |
| Approval expired | Disable approval controls and show expiry time. Offer a new approval request. |
| Payload changed after approval | Show `Action changed after approval`; block execution and require a fresh decision. |
| Policy missing | Block by default. Provide the policy path that should govern the action. |
| Unknown recipient or merchant | Treat as a reason for review or block, based on policy. Do not collapse it into a generic error. |
| Duplicate request | Show prior receipt and prevent a second execution. |

## 9. Design QA checklist

Before shipping a screen, confirm:

- Can a non-engineer explain why the action was allowed, blocked, or held?
- Does the screen show the affected target and irreversible impact before confirmation?
- Is the policy reference available without becoming the headline?
- Is every status readable without color?
- Is the primary action correct for the risk level?
- Does the screen still make sense with long names, zero data, expired approval, and a policy error?
- Are all visual effects restrained enough for an enterprise security product?
