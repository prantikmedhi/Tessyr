# Tessyr main flows

## Purpose

Tessyr governs what an AI agent may do through connected tools. It evaluates a requested action against a scoped grant, collects human approval where needed, executes only after a valid decision, and records a receipt that can be checked later.

The product is not the agent itself. The agent remains responsible for planning and proposing tool calls. Tessyr is the control point between the agent and an action-capable tool.

This document describes the intended experience for the first product release. The first release supports a controlled action lab and selected sandbox integrations. It does not connect to real bank accounts or production systems by default.

## Actors

| Actor | What they can do |
| --- | --- |
| Workspace owner | Creates the workspace, connects tools, assigns admins, sets default policy. |
| Policy admin | Creates, changes, revokes, and reviews grants. Usually an operations or security lead. |
| Agent operator | Connects an agent and asks it to perform work. Cannot broaden authority unless also a policy admin. |
| Approver | Confirms or rejects a request placed in the approval queue. Their approval has a defined scope and expiry. |
| AI agent | Requests an action through the Tessyr gateway. It can never self-approve. |
| Tool provider | The service that ultimately performs an action: a payment sandbox, email system, GitHub repository, or internal API. |
| Auditor | Reviews grants, decisions, receipts, and failed attempts. Read-only by default. |

## Terms used in the interface

| Term | Meaning |
| --- | --- |
| Agent identity | A signed, non-human identity registered to one workspace and environment. |
| Tool | A bounded capability, such as `payments.create` or `github.pull_request.open`. |
| Action request | A concrete request that includes a tool, parameters, reason, and idempotency key. |
| Grant | A revocable set of permissions assigned to one agent. It contains scope, limits, expiry, and approval rules. |
| Policy decision | Tessyr's result for an action request: allow, deny, or require approval. |
| Approval | A signed decision by an eligible human for one request or a tightly bounded class of requests. |
| Receipt | An immutable record of the request, decision, execution outcome, and evidence references. |

## System boundary

```mermaid
flowchart LR
    A[Agent runtime] -->|signed action request| G[Tessyr gateway]
    G --> P[Policy engine]
    P -->|allow| X[Tool adapter]
    P -->|approval needed| Q[Approval queue]
    Q -->|signed approval| G
    P -->|deny| R[Decision receipt]
    X --> T[Sandbox or connected tool]
    T --> R
    G --> R
    R --> V[Audit log and receipt viewer]
```

Tessyr receives all tool calls before they reach a tool provider. It does not make an agent's decision for it. It evaluates the action the agent selected and returns an enforceable result.

## Flow 1: workspace onboarding

### Goal

Create a safe workspace with an owner, an initial environment, and no active authority until the owner deliberately creates it.

### Entry points

- Owner signs in for the first time.
- An owner accepts an organization invitation.
- A developer creates a workspace through the API.

### Steps

1. The owner enters organization name, workspace name, and intended environment: `local lab`, `sandbox`, or `production`.
2. Tessyr creates a workspace and assigns the creator as owner.
3. Tessyr shows a short setup checklist. The default posture is deny.
4. The owner chooses one starter tool from the controlled action lab:
   - simulated payments
   - simulated email
   - simulated file deletion
5. Tessyr creates a test environment and tool credentials scoped only to that environment.
6. The owner creates or invites an approver. The owner may also act as the only approver for a personal sandbox workspace.
7. Tessyr opens the dashboard on the empty "Agents" view and prompts the owner to create an agent identity.

### Guardrails

- Production integration setup is visually separate from sandbox setup.
- Production tools require a second confirmation and at least one named policy admin.
- No starter template permits irreversible actions without human approval.
- The workspace starts with an immutable audit log and a default retention policy visible to the owner.

### Completion state

The workspace has an owner, one environment, no agents, no grants, and one or more safe tools available for testing.

## Flow 2: register an agent

### Goal

Give an external or internal AI runtime a unique identity without granting it authority yet.

### Steps in the console

1. The operator selects **New agent**.
2. They enter:
   - agent name, for example `Procurement Copilot`
   - owner team
   - runtime type: MCP client, API client, or managed demo agent
   - environment
   - optional description of its job
3. Tessyr displays a machine-readable agent ID and one-time registration secret.
4. The operator installs the Tessyr gateway wrapper or configures the MCP endpoint in the agent runtime.
5. The runtime exchanges the one-time secret for an agent credential. The secret cannot be used again.
6. Tessyr records the first successful handshake and shows the agent as **Connected, no authority**.
7. The operator runs a test call to `tessyr.whoami`. Tessyr returns the agent identity, workspace, environment, and empty grant list.

### Credentials and rotation

- Credentials are environment-specific. A sandbox credential cannot call production tools.
- Credentials are stored only in the agent runtime's secret store, never shown again in the Tessyr UI.
- The operator can rotate a credential. Rotation ends the prior credential after a configurable overlap period.
- Deleting the agent identity immediately disables all credentials and active sessions.

### Completion state

The agent can authenticate to Tessyr but every action request returns `DENY: no_matching_grant`.

## Flow 3: create a scoped grant

### Goal

Let a policy admin give one agent a narrow, understandable authority.

### Grant authoring experience

The policy admin starts from a sentence-like form:

> Allow **Procurement Copilot** to create a simulated payment up to **$1,000** with approved merchants until **Friday, 18:00 IST**. Ask for approval above that amount.

The UI compiles this into a machine-readable preview. The preview is editable and is the source of enforcement.

```json
{
  "agent": "agt_procurement_copilot",
  "tool": "payments.create",
  "environment": "sandbox",
  "constraints": {
    "currency": ["USD"],
    "amount": { "lte": 1000 },
    "merchant_allowlist": ["mrc_confhall", "mrc_acme_hosting"],
    "purpose_tags": ["event", "software"],
    "idempotency_required": true
  },
  "approval": {
    "when": "amount > 1000 OR merchant_not_allowlisted",
    "eligible_roles": ["finance_approver"],
    "expires_in_minutes": 30
  },
  "valid_until": "2026-07-24T12:30:00Z"
}
```

### Steps

1. Policy admin selects an agent and a connected tool.
2. They choose a template, such as "Payment with spend cap" or "Read-only GitHub access," or start blank.
3. They define action scope:
   - allowed verbs
   - resource or merchant allowlist
   - amount, rate, and time limits where relevant
   - environment
   - purpose tags or data classification rules
4. They choose the response for anything outside the automatic scope: deny or require approval.
5. They set expiry and review whether the grant can be delegated. Delegation is off by default for the MVP.
6. Tessyr shows plain-language policy, JSON preview, and example actions that would allow, deny, or request approval.
7. The admin confirms. Tessyr issues a versioned grant ID and records the grant receipt.
8. The console shows the agent's current authority in a compact, readable list.

### Validation before issuance

Tessyr rejects a grant if it has no expiry in a production environment, permits a destructive wildcard, names a non-existent tool, or contains contradictory constraints. The UI explains the problem before the grant can be saved.

### Completion state

The agent receives only the authority described in the active grant. Any older version is preserved in the audit history but no longer evaluated.

## Flow 4: an agent requests an action

### Request contract

The gateway accepts a signed action request. The request must include a concrete tool and parameters, an idempotency key, and enough context to evaluate policy.

```json
{
  "request_id": "req_01JX...",
  "agent_id": "agt_procurement_copilot",
  "tool": "payments.create",
  "action": "create",
  "parameters": {
    "amount": 950,
    "currency": "USD",
    "merchant_id": "mrc_confhall",
    "memo": "Developer conference sponsorship"
  },
  "purpose": "Sponsor the developer conference approved in Q3 events plan",
  "idempotency_key": "sponsor-confhall-2026-q3",
  "timestamp": "2026-07-19T10:15:00Z"
}
```

### Evaluation sequence

```mermaid
sequenceDiagram
    participant A as AI agent
    participant G as Tessyr gateway
    participant P as Policy engine
    participant H as Human approver
    participant T as Tool provider
    participant L as Receipt log

    A->>G: Signed action request
    G->>G: Authenticate agent and verify nonce
    G->>P: Resolve active grants + evaluate constraints
    alt Action is within grant
        P-->>G: ALLOW
        G->>T: Execute with adapter credential
        T-->>G: Outcome + external reference
        G->>L: Persist receipt
        G-->>A: Completed action + receipt ID
    else Approval is required
        P-->>G: REQUIRE_APPROVAL
        G->>H: Approval request with diff and expiry
        H-->>G: Approve or reject
        G->>L: Persist decision
        opt Approved and request still valid
            G->>T: Execute exact approved action
            T-->>G: Outcome
            G->>L: Persist execution receipt
        end
        G-->>A: Approval outcome + receipt ID
    else Action is outside policy
        P-->>G: DENY with reason code
        G->>L: Persist denial receipt
        G-->>A: Denied action + remediation hints
    end
```

### Checks applied in order

1. Verify signature, timestamp, nonce, and agent credential.
2. Resolve workspace, environment, and active agent identity.
3. Find grants matching the tool and action.
4. Check grant status, expiry, revocation status, and version.
5. Validate parameters against constraints: amount, merchant, resource path, rate, classification, and purpose where configured.
6. Apply global workspace policy. Global policy can be stricter than a grant.
7. Check idempotency. A repeated request with the same key returns the prior result instead of executing again.
8. Return `ALLOW`, `DENY`, or `REQUIRE_APPROVAL` with a receipt ID.

## Flow 5: allow outcome

### When it happens

The action is fully inside an active grant and no global policy needs human review.

### User and agent experience

1. The gateway returns an `ALLOW` decision to the tool adapter, not directly to an untrusted client.
2. The adapter calls the tool provider using a credential stored by Tessyr or a narrowly scoped delegated token.
3. The adapter waits for an outcome. It records the external reference, response code, and a redacted result summary.
4. Tessyr writes a receipt with both the policy decision and execution result.
5. The agent receives a structured response: `completed`, `failed`, or `pending_provider_confirmation`.

### Example response

```json
{
  "status": "completed",
  "decision": "ALLOW",
  "receipt_id": "rct_01JX...",
  "provider_reference": "pay_sbx_8K2...",
  "summary": "Created simulated payment of USD 950 to ConfHall."
}
```

### What the console shows

The activity page shows the requested action, the grant that allowed it, the parameters evaluated, the provider result, and the receipt hash. Sensitive fields are masked according to the workspace's audit permissions.

## Flow 6: deny outcome

### When it happens

Tessyr denies an action if no grant matches, a grant is expired or revoked, constraints fail, a required field is missing, a replay is detected, or workspace policy prohibits the operation.

### Denial response

```json
{
  "status": "denied",
  "decision": "DENY",
  "reason_code": "AMOUNT_EXCEEDS_GRANT",
  "reason": "Requested amount USD 1,800 exceeds grant cap USD 1,000.",
  "receipt_id": "rct_01JX...",
  "next_actions": [
    "Request finance approval for this exact action.",
    "Submit a new request at or below USD 1,000."
  ]
}
```

### Rules

- Denied requests never reach the tool provider.
- A denial always receives a receipt, including denied requests made by unauthenticated identities where possible.
- Reason text is useful but does not expose sensitive policy details to an agent that lacks permission to see them.
- Repeated denials can trigger an alert, but the agent is not silently retried.

## Flow 7: require approval

### When it happens

The request matches a grant but crosses a threshold, names a new merchant, triggers a higher-risk action, or requires an explicit human decision by policy.

### Approval object

An approval binds to the exact action digest. It includes the request ID, approved parameters, selected approver, expiry, and decision signature. It cannot be replayed for a different request, amount, merchant, or tool.

```mermaid
flowchart TD
    R[Agent requests action] --> E[Policy evaluates exact request]
    E --> Q{Needs approval?}
    Q -->|No| A[Allow]
    Q -->|Yes| N[Create approval request]
    N --> U[Notify eligible approvers]
    U --> D{Decision before expiry?}
    D -->|Approve exact digest| X[Execute once]
    D -->|Reject| Z[Mark denied]
    D -->|No response| Y[Expire request]
    X --> C[Issue execution receipt]
    Z --> C
    Y --> C
```

### Approver interaction

Approvers receive an inbox item in the Tessyr console and, if enabled, a Slack or email notification. The interaction contains:

- who requested the action and why
- the exact action and its parameters
- what changed relative to the agent's automatic grant
- the applicable policy and grant ID
- external context links, such as an invoice or deal record
- approval expiry
- three choices: approve once, reject, or request changes

The approver cannot edit an action in place. If they need a different amount or merchant, they select **Request changes** and Tessyr creates a new proposed action. The agent must submit a fresh request, which receives a new digest.

### Approval states

| State | Meaning |
| --- | --- |
| Pending | Awaiting a decision from an eligible approver. |
| Approved | Exact action digest may execute once before expiry. |
| Rejected | The request cannot execute. |
| Expired | No valid decision before expiry. |
| Superseded | A new request replaced this request after changes. |
| Cancelled | Agent operator or policy admin withdrew the request. |

### Separation of duties

For a workspace with an approval policy, an agent operator cannot approve their own agent's request. A policy admin may configure two-person approval for actions above a defined threshold; this is outside the initial hackathon demo but should be represented in the policy model.

## Flow 8: receipt and audit trail

### Goal

Make every decision reconstructable without exposing credentials or raw sensitive payloads.

### Receipt contents

```json
{
  "receipt_id": "rct_01JX...",
  "timestamp": "2026-07-19T10:15:04Z",
  "workspace_id": "wrk_demo",
  "environment": "sandbox",
  "agent_id": "agt_procurement_copilot",
  "request_digest": "sha256:...",
  "tool": "payments.create",
  "decision": "ALLOW",
  "policy_version": "pol_01JX:v4",
  "grant_id": "grt_01JX",
  "execution": {
    "status": "completed",
    "provider_reference": "pay_sbx_8K2..."
  },
  "previous_receipt_hash": "sha256:...",
  "receipt_hash": "sha256:..."
}
```

### Receipt viewer

The receipt page uses a calm ledger layout. The top area gives a plain answer, such as **Allowed and completed** or **Denied before execution**. The detail area lists identity, policy, action, decision, execution, and linked evidence in that order.

Auditors can filter by agent, tool, outcome, date, grant, or approver. They can export a filtered report as JSON or CSV. Exports include masked values unless the requester has a sensitive-audit role.

### Integrity

Receipts append to a hash-linked chain per workspace. The MVP can use a managed append-only database table plus periodic signed checkpoints. A later enterprise version may support customer-owned key material and external notarization. Hash chaining is an integrity control, not a claim that the underlying provider action was successful; provider references and confirmation state remain visible.

## Flow 9: revoke authority

### Goal

Stop future actions quickly when a project ends, an agent is compromised, or a policy changes.

### Revocation choices

| Target | Effect |
| --- | --- |
| Single grant | Stops only actions covered by that grant. |
| Agent credential | Stops the agent from authenticating. Existing grants remain in history but cannot be used until a new credential is issued. |
| Agent identity | Disables all credentials and grants for that agent. |
| Tool connection | Stops all agents from using that connected tool in the selected environment. |
| Workspace emergency stop | Denies all non-read actions immediately. |

### Steps

1. Admin opens the relevant grant, agent, tool, or workspace control.
2. Admin selects **Revoke** or **Emergency stop** and enters a short reason.
3. Tessyr records a signed revocation event immediately.
4. The policy engine consults the current revocation state for every request, so a cached old grant cannot authorize a new action.
5. Pending approvals tied to the revoked scope become `cancelled_by_revocation`.
6. Requests already at a tool provider cannot always be undone. Tessyr clearly distinguishes `not sent`, `sent`, `provider processing`, and `completed` states.

### Emergency stop behavior

Emergency stop does not delete policy or audit history. It blocks non-read execution while allowing owners and auditors to inspect the system. Re-enabling requires an explicit owner action and creates a new receipt.

## Flow 10: failures, replay, and uncertain execution

### Principle

An agent should never guess whether an action occurred. Tessyr treats decision success and provider execution success as separate states.

### Failure paths

| Situation | Tessyr behavior |
| --- | --- |
| Agent sends identical request again | Uses idempotency key and returns prior receipt; does not execute twice. |
| Agent sends same content with a new key | Evaluates as new action; duplicate-detection signal may require approval. |
| Network times out before provider call | Marks `not_executed` and allows retry with same idempotency key. |
| Network times out after provider call | Marks `execution_unknown`; queries provider by idempotency key before any retry. |
| Provider rejects request | Records `provider_failed`, preserves the allow decision, and returns provider-safe error detail. |
| Provider receives an action after grant expires | Adapter should reject because it uses a short-lived execution token. Receipt records the expiry failure. |
| Approval expires mid-flow | Adapter validates approval immediately before execution; expired approval cannot execute. |
| Parameters change after approval | Digest mismatch; create a fresh approval request. |
| Compromised agent credential suspected | Rotate credential and revoke agent or workspace authority; review request history. |

### Replay protection

Each request includes a timestamp, nonce, signature, and idempotency key. Tessyr stores recent nonces within an acceptance window and rejects duplicates. The action digest covers normalized parameters, tool, environment, agent identity, grant context, and idempotency key. A valid approval signs this digest.

### Status model

```mermaid
stateDiagram-v2
    [*] --> Received
    Received --> Denied: policy rejects
    Received --> PendingApproval: approval required
    PendingApproval --> Approved: approver signs
    PendingApproval --> Rejected: approver rejects
    PendingApproval --> Expired: approval timeout
    Approved --> Executing: exact digest valid
    Received --> Executing: automatic allow
    Executing --> Completed: provider confirms
    Executing --> Failed: provider rejects
    Executing --> Unknown: timeout after send
    Unknown --> Completed: provider lookup confirms
    Unknown --> Failed: provider lookup confirms failure
    Denied --> [*]
    Rejected --> [*]
    Expired --> [*]
    Completed --> [*]
    Failed --> [*]
```

## Flow 11: controlled Action Lab

### Goal

Let teams test enforcement without real money, production accounts, or customer data.

### Included lab tools

| Tool | Safe behavior | Main policy controls |
| --- | --- | --- |
| Simulated payments | Creates a fake payment and provider receipt. Never moves funds. | Amount cap, merchant allowlist, currency, rate limit. |
| Simulated email | Creates an outbound email record in the lab inbox. | Recipient domain, approved recipients, subject/body classification, approval. |
| Simulated deletion | Moves a seeded lab file to a recoverable trash state. | File path allowlist, destructive-action approval, time window. |

### Test matrix

| Case | Request | Expected outcome |
| --- | --- | --- |
| Under cap | Pay USD 950 to approved merchant | Allow and receipt. |
| Over cap | Pay USD 1,800 to approved merchant | Require approval or deny, based on policy. |
| Unknown merchant | Pay USD 500 to a new merchant | Require approval. |
| Expired grant | Use grant after its end time | Deny. |
| Duplicate request | Repeat same idempotency key | Return first receipt, no second payment. |
| Changed request after approval | Change amount after approval | Deny due to digest mismatch. |
| Emergency stop | Submit permitted payment after stop | Deny before provider call. |

## Flow 12: MVP demo script

### Setup before judges arrive

- Workspace: `Tessyr demo`
- Environment: `sandbox`
- Agent: `Event Procurement Agent`
- Tool: `Simulated payments`
- Active grant: allow payments up to USD 1,000 to `ConfHall`, valid today. Require finance approval above USD 1,000.
- Approver: `Finance Lead`, logged into a second browser window or phone-sized view.
- Seeded prior receipt: one permitted USD 450 payment, visible in the activity log.

### Five-minute sequence

1. **Show the problem, 20 seconds.**

   The agent can find a sponsorship offer, but it should not spend money just because it can call a payment API.

2. **Show the grant, 30 seconds.**

   Open the agent card. Read the scope plainly: event sponsorships, ConfHall, up to USD 1,000, sandbox only, expires today.

3. **Run an allowed action, 45 seconds.**

   Ask the agent to buy a USD 950 sponsorship. The action passes policy, reaches the simulator, and creates a receipt.

4. **Run the difficult action, 60 seconds.**

   Ask for the USD 1,800 sponsorship. Tessyr blocks execution and opens a finance approval request. The payment simulator has not been called.

5. **Approve once, 45 seconds.**

   On the approver view, show exact merchant, amount, reason, grant limit, and 30-minute expiry. Select **Approve once**.

6. **Execute the approved exact action, 30 seconds.**

   Return to the agent view. Tessyr executes USD 1,800 once and displays receipt with approver identity, provider reference, and action digest.

7. **Prove the guardrail, 30 seconds.**

   Change the amount to USD 1,900 and retry using the earlier approval. Tessyr denies it because approval binds to USD 1,800 only.

8. **Show the audit record, 30 seconds.**

   Open the receipt chain. Show the allow, approval, execution, and failed replay attempt. End on the emergency stop control, without activating it unless asked.

### What judges should understand

An agent can operate fast inside a narrow boundary. When it crosses that boundary, a human sees the exact proposed action and decides. Tessyr has a record of both the decision and the outcome.

## Product acceptance criteria

The MVP is ready for a controlled demo when all of the following are true:

- An ungranted agent cannot execute any Action Lab tool.
- A scoped grant allows only matching action parameters.
- The policy engine produces deterministic allow, deny, or approval-required results.
- Approval binds to an exact, tamper-evident action digest and expires.
- One request cannot create two tool executions.
- Every request, including denial and failure, has a viewable receipt.
- Revocation is evaluated before execution and cancels affected pending approvals.
- The UI clearly separates sandbox from production and never presents simulated payment as real money.

