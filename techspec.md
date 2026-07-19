# Tessyr technical specification

## 1. Purpose and scope

Tessyr is an authority control plane for AI agents. It sits between an agent and the tools that can change the outside world. Before a tool executes, Tessyr evaluates who delegated authority, what action is requested, whether that action is inside the granted scope, and whether a human must approve it.

The first release controls high-impact MCP tool calls: payments, refunds, vendor-record changes, outbound emails, and repository deployment actions. It records a tamper-evident receipt for every decision. Tessyr does not make a business decision for the user. It enforces a policy that a person or organization has already set.

### Goals

- Stop an agent action that exceeds its delegated authority.
- Require a fresh human approval for actions that policy marks as sensitive.
- Give an auditor enough evidence to reconstruct any decision.
- Work with existing agents through a thin MCP proxy or SDK.
- Fail closed when policy, identity, approval, or receipt storage is unavailable.

### Non-goals for v1

- General identity provider replacement.
- Fraud detection or merchant risk scoring.
- Autonomous contract signing.
- On-chain settlement or a public reputation network.
- Enforcement over tools that do not use the Tessyr gateway.

## 2. System model

Every protected request has five subjects:

| Subject | Meaning | Example |
|---|---|---|
| Principal | Human or service that owns authority | `user:maya@northstar.com` |
| Agent | Software identity acting for a principal | `agent:procurement-assistant` |
| Capability grant | Signed, revocable permission | `grant_01J...` |
| Action | A typed tool invocation | `payment.create` |
| Resource | Object the action affects | merchant, repository, invoice, mailbox |

The enforcement decision is deterministic:

`decision = evaluate(principal, agent, grant, action, resource, context, policy_version)`

The result is one of `ALLOW`, `DENY`, or `REQUIRE_APPROVAL`. A downstream tool is called only after `ALLOW`, or after a valid approval converts the pending request into an allowed one.

## 3. Reference architecture

```text
Agent runtime
   |
   | MCP / HTTPS tool request + Tessyr access token
   v
Tessyr gateway
   |-- Token and agent identity verifier
   |-- Request schema validator
   |-- Policy decision point (PDP)
   |-- Approval service
   |-- Receipt service
   `-- Tool adapter / MCP proxy
            |
            v
     Stripe test mode, GitHub, Slack, internal APIs

Control plane
   |-- Organization and RBAC service
   |-- Grant and policy management API
   |-- Audit query API
   `-- Admin web application

Data plane
   |-- PostgreSQL: durable state
   |-- Redis: short-lived approvals, idempotency, rate limits
   `-- Object storage: encrypted receipt exports and attachments
```

The gateway is stateless apart from short-lived caches. It must be deployable in multiple replicas. PostgreSQL remains the source of truth for grants, policy versions, approvals, action attempts, and receipts.

## 4. Core components

### 4.1 Identity and token service

Humans authenticate through the organization identity provider using OIDC. Agents use short-lived JWTs minted by Tessyr after their workload identity authenticates. Each agent token contains:

```json
{
  "iss": "https://api.tessyr.dev",
  "sub": "agent_01J9...",
  "org_id": "org_01J9...",
  "principal_id": "usr_01J9...",
  "grant_ids": ["grn_01J9..."],
  "aud": "tessyr-gateway",
  "jti": "tok_01J9...",
  "iat": 1760000000,
  "exp": 1760000900
}
```

Tokens expire in 15 minutes. The gateway checks a denylist for revoked tokens and grants. Token signing keys rotate through a JWKS endpoint. A token never carries a complete policy; the gateway always evaluates the current policy version.

### 4.2 Grant service

A grant delegates a bounded capability from a principal to one agent. Grants are versioned and can be revoked immediately.

```json
{
  "id": "grn_01J9...",
  "org_id": "org_01J9...",
  "principal_id": "usr_01J9...",
  "agent_id": "agt_01J9...",
  "status": "active",
  "scope": ["payment.create"],
  "constraints": {
    "currency": "USD",
    "max_amount_minor": 100000,
    "merchant_allowlist": ["mer_aws", "mer_linear"],
    "requires_reason": true,
    "delegation_depth": 0
  },
  "valid_from": "2026-07-19T09:00:00Z",
  "expires_at": "2026-07-26T09:00:00Z",
  "created_by": "usr_01J9...",
  "revoked_at": null,
  "version": 3
}
```

Grants use an explicit allowlist. A missing constraint never broadens authority. `delegation_depth: 0` means the agent may not mint a sub-grant. Delegation, if released later, must reduce scope, value, or time and record the full grant chain.

### 4.3 Policy decision point

The policy decision point (PDP) evaluates a normalized action against organization policy and the referenced grant. It is a pure service: given the same input and policy version, it returns the same result.

Evaluation order:

1. Authenticate caller and bind the agent to the organization.
2. Validate action payload against the action schema.
3. Resolve current grant status and principal membership.
4. Reject expired, revoked, suspended, or cross-organization grants.
5. Match action type and resource selectors against the grant.
6. Apply amount, merchant, repository, recipient, rate, time, and environment constraints.
7. Apply organization rules, including risk tier and separation-of-duties rules.
8. Return `ALLOW`, `DENY`, or `REQUIRE_APPROVAL` with machine-readable reason codes.

Policy rules are stored as versioned JSON documents. Start with a small internal DSL rather than allowing arbitrary user code.

```json
{
  "id": "pol_prod_deploy",
  "version": 7,
  "when": {
    "action": "github.deployment.create",
    "resource.environment": "production"
  },
  "effect": "REQUIRE_APPROVAL",
  "approval": {
    "roles_any": ["release_manager", "engineering_manager"],
    "minimum_approvers": 1,
    "expires_in_seconds": 900
  }
}
```

The PDP produces an explanation tree that records every matched rule. The web UI may show a concise explanation, but the receipt stores the exact rule IDs and constraint values.

### 4.4 Gateway and tool adapters

The gateway exposes an MCP server for agent clients and an HTTPS API for service clients. Each protected tool has an adapter that:

- declares a strict JSON Schema for inputs and output;
- maps normalized fields to the provider API;
- receives only the provider credentials needed for that integration;
- supplies an idempotency key derived from the approved action ID;
- redacts provider secrets before logging;
- reports provider result or failure back to the receipt service.

Adapters must not accept a free-form URL, shell command, or arbitrary provider method in v1. Tool names are static and individually reviewed.

### 4.5 Approval service

An approval binds a specific action digest to a named approver. It is not a reusable blanket "yes."

The gateway creates a pending approval when PDP returns `REQUIRE_APPROVAL`. The approval UI shows the canonical action summary, policy reason, amount, target, and expiry. The approver can approve, deny, or edit an allowed field if the policy permits a revision.

The approval signature covers:

```text
org_id | action_id | action_hash | policy_version | decision_id |
approver_id | outcome | issued_at | expires_at | nonce
```

Any payload change creates a new action hash and invalidates the existing approval. Approval links are single-use and expire in 15 minutes by default.

### 4.6 Receipt ledger

Every request creates an immutable receipt, including denials. Receipts are append-only; corrections are later events, never in-place edits. A receipt chain hash prevents silent deletion or reordering.

```json
{
  "receipt_id": "rcp_01J9...",
  "sequence": 441,
  "previous_hash": "sha256:...",
  "event_hash": "sha256:...",
  "timestamp": "2026-07-19T10:13:20.181Z",
  "org_id": "org_01J9...",
  "actor": {"type": "agent", "id": "agt_01J9..."},
  "principal_id": "usr_01J9...",
  "action": {
    "id": "act_01J9...",
    "type": "payment.create",
    "payload_hash": "sha256:...",
    "summary": "USD 950.00 to AWS Marketplace"
  },
  "authorization": {
    "grant_id": "grn_01J9...",
    "policy_version": 12,
    "decision": "ALLOW",
    "decision_reasons": ["within_grant_limit", "merchant_allowed"],
    "approval_id": null
  },
  "execution": {
    "status": "succeeded",
    "provider": "stripe_test",
    "provider_reference": "pi_..."
  }
}
```

Daily receipt roots are signed with a KMS-backed organization ledger key and written to object storage. Later releases may anchor the root externally, but v1 does not need a blockchain.

## 5. Data model

PostgreSQL tables:

| Table | Important fields |
|---|---|
| `organizations` | id, name, status, plan |
| `users` | id, org_id, email, auth_subject, status |
| `roles`, `role_bindings` | RBAC assignments and scope |
| `agents` | id, org_id, name, workload_identity, status, owner_id |
| `grants` | ids, scope JSONB, constraints JSONB, lifecycle, version |
| `policies` | org_id, rule JSONB, version, active status |
| `actions` | immutable normalized request, payload hash, idempotency key |
| `decisions` | action_id, outcome, policy version, explanation JSONB |
| `approvals` | decision_id, action hash, approver, outcome, expiry, signature |
| `executions` | action_id, adapter, provider reference, status, redacted response |
| `receipts` | sequence, receipt JSONB, prior hash, event hash |
| `webhook_deliveries` | event, destination, retry state |

All primary IDs use ULIDs to keep records sortable. Business rows include `org_id` and use database row-level security as a second isolation layer. Amounts use integer minor units, never floating-point numbers. Provider secrets live only in a KMS-backed secrets manager; their database references are opaque identifiers.

## 6. APIs and MCP surface

### Public HTTPS API

`POST /v1/actions/evaluate`

```json
{
  "action_type": "payment.create",
  "resource": {"merchant_id": "mer_aws", "account_id": "acct_test_123"},
  "parameters": {"amount_minor": 95000, "currency": "USD", "reason": "Conference sponsorship"},
  "grant_id": "grn_01J9...",
  "idempotency_key": "client-generated-uuid"
}
```

Response:

```json
{
  "action_id": "act_01J9...",
  "decision": "REQUIRE_APPROVAL",
  "decision_id": "dec_01J9...",
  "reason_codes": ["payment_above_auto_approve_limit"],
  "approval_url": "https://app.tessyr.dev/a/apr_01J9...",
  "expires_at": "2026-07-19T10:28:20Z"
}
```

`POST /v1/actions/{action_id}/execute` executes only a prior `ALLOW` decision or a still-valid approved decision. It requires the original action hash and idempotency key.

`POST /v1/grants`, `PATCH /v1/grants/{id}`, `POST /v1/grants/{id}/revoke` manage grants. A grant update creates a new version. Revocation is immediate and emits an audit event.

`GET /v1/receipts/{receipt_id}` returns a redacted receipt to an authorized caller. `GET /v1/audit` supports date, agent, action type, outcome, and principal filters.

### MCP tools

The Tessyr MCP server exposes only protected wrappers:

```text
tessyr_payment_create(amount_minor, currency, merchant_id, reason, grant_id)
tessyr_email_send(to, subject, body_ref, grant_id)
tessyr_github_deploy(repo, environment, ref, grant_id)
tessyr_action_status(action_id)
```

Each tool describes what it does and returns a decision object. It never returns raw provider credentials. Agents must treat a `REQUIRE_APPROVAL` result as pending work, not a prompt to retry with altered fields.

### Webhooks

Events include `approval.requested`, `approval.resolved`, `action.denied`, `action.executed`, `grant.revoked`, and `integration.failed`. Deliveries use HMAC SHA-256 signatures, timestamp headers, exponential backoff, and a 24-hour retry window.

## 7. Authorization and RBAC

Organization roles:

| Role | Rights |
|---|---|
| Owner | Billing, SSO, policies, integrations, all audit data |
| Security admin | Policies, grants, integration configuration, audit data |
| Agent manager | Create agents and grants within assigned business units |
| Approver | Approve actions covered by assigned approval roles |
| Auditor | Read receipts and exports only |
| Member | View own agents and pending requests |

RBAC controls who administers Tessyr. Capability grants control what an agent may do. Both must permit an action. Separation-of-duties rules prevent the grant creator, agent owner, and approver from being the same person for configurable action classes such as payments above a threshold.

## 8. Security requirements

- TLS 1.3 in transit; AES-256 encryption at rest through managed storage encryption.
- KMS-managed envelope encryption for integration tokens, receipt exports, and approval signing keys.
- OIDC PKCE for human login; short-lived JWTs and workload identity federation for agents.
- Strict tenant isolation in application queries and PostgreSQL row-level security.
- Payload schema validation before policy evaluation; body size limits and content-type checks at the edge.
- Canonical JSON serialization before hashing. Hashes use SHA-256; signatures use Ed25519 or KMS-backed asymmetric keys.
- Provider credentials never reach the agent runtime. The adapter uses an organization-scoped connection only after authorization succeeds.
- Redact account numbers, access tokens, email bodies, and attachment content in logs. Retain content references and hashes when full content is not necessary.
- Rate limits per organization, agent, IP, action type, and integration. Circuit-break adapters after repeated provider failures.
- Outbound integration domains are allowlisted. Webhook receivers must verify signatures and protect against replay.
- Security events include policy edits, role changes, credential connection, grant creation, revocation, and failed authorization patterns.

## 9. Error handling and failure modes

The gateway uses stable machine codes so agents and UIs can respond without parsing prose.

| HTTP | Code | Meaning | Behavior |
|---|---|---|---|
| 400 | `INVALID_ACTION_SCHEMA` | Missing or invalid typed fields | Reject without execution |
| 401 | `INVALID_AGENT_TOKEN` | Missing, expired, or invalid token | Reject |
| 403 | `GRANT_SCOPE_DENIED` | Action outside grant | Create denied receipt |
| 403 | `CONSTRAINT_VIOLATION` | Amount, target, time, or rate failed | Create denied receipt |
| 409 | `IDEMPOTENCY_CONFLICT` | Key reused with changed payload | Reject and alert client |
| 410 | `APPROVAL_EXPIRED` | Approval no longer valid | Require a new approval |
| 423 | `ACTION_PENDING_APPROVAL` | Decision awaits human | Return approval reference |
| 429 | `RATE_LIMITED` | Caller exceeded limit | Retry after supplied duration |
| 502 | `INTEGRATION_FAILED` | Provider cannot complete action | Do not retry unsafe actions automatically |
| 503 | `POLICY_UNAVAILABLE` | PDP or grant store unavailable | Fail closed; do not execute |

For money movement and other non-idempotent actions, the adapter queries the provider by idempotency key before retrying. If execution state is unknown, the receipt status is `unknown` and the system opens an operator review rather than assuming failure.

## 10. Observability and audit

Every gateway request carries a W3C trace ID and an action ID. OpenTelemetry spans cover token verification, grant resolution, policy evaluation, approval delivery, adapter invocation, and receipt commit.

Operational metrics:

- policy evaluation latency, p50/p95/p99;
- decisions by allow/deny/approval outcome and reason code;
- approval completion and expiry rates;
- provider errors, retries, and unknown execution states;
- grant revocation propagation time;
- receipt write failure rate;
- suspicious denies by agent or IP.

Alerts fire for failed-closed traffic spikes, new integration credential use, repeated denied high-value attempts, broken receipt-chain verification, and a backlog of unknown execution states. Audit exports are CSV and signed JSON, with a receipt-root proof for the selected period.

## 11. Test strategy

### Unit tests

- Policy constraint combinations, missing fields, time boundaries, and currency minor-unit arithmetic.
- Canonical payload hashing and signature verification.
- Grant revocation, expiration, version changes, and delegation-depth checks.
- Approval replay, changed payload, expired approval, and unauthorized approver cases.

### Integration tests

- Stripe test-mode payment below cap, above cap, disallowed merchant, duplicate request, and provider timeout.
- GitHub App deployment to a throwaway repository, production approval gate, and revoked connection.
- Slack approval interaction with signature validation and a stale approval button.
- MCP Inspector calls against every exposed tool schema.

### Security tests

- Cross-tenant access attempts on every route.
- Token substitution, audience mismatch, revoked JTI, and key rotation.
- SSRF, oversized body, prompt injection in action reason strings, and malformed provider webhooks.
- Receipt-chain tampering simulation and daily-root verification.

### End-to-end acceptance scenarios

1. Agent requests a USD 950 payment to an allowlisted test merchant under its cap; gateway executes once and stores a successful receipt.
2. Agent requests USD 1,800 with a USD 1,000 cap; gateway denies it, never calls Stripe, and stores a denial receipt.
3. Agent requests a production deployment; approver accepts; payload changes from commit `a1` to `b2`; execution is blocked until a new approval exists.
4. Organization revokes a grant while an approval is pending; pending action cannot execute.
5. Policy service is unavailable; gateway returns `POLICY_UNAVAILABLE` and does not call any provider.

## 12. Deployment and operations

Start as a modular monolith: TypeScript services on a container platform, PostgreSQL, Redis, managed object storage, managed KMS, and an OpenTelemetry collector. Separate the gateway, policy evaluator, and adapters into independently scalable services when traffic or isolation needs justify it.

Environments are `local`, `staging`, and `production`. Each has separate OAuth applications, KMS keys, databases, and Stripe accounts. Production access requires SSO, MFA, and just-in-time administrator elevation. Infrastructure is provisioned through Terraform; database migrations run in CI before application rollout.

Deploy through canary releases. Health checks cover database reachability, policy bundle availability, KMS signing, and adapter dependency state. A failed health check removes the pod from service. The gateway must fail closed for protected execution paths, but the audit UI may show cached read-only data during an outage.

## 13. Build sequence

1. Implement local Action Lab with fake payment, email, and file-deletion adapters.
2. Add grants, static policy rules, PDP decisions, and append-only receipts.
3. Add Slack approval UI and action-hash binding.
4. Connect Stripe test mode and GitHub App sandbox.
5. Add organizations, RBAC, OIDC, SSO, audit search, and webhook delivery.
6. Harden provider adapters, run external security review, then support real customer connections.

The demo must prove enforcement, not merely show a dashboard: request an over-limit payment, block it, receive a human approval after the cap changes or a one-time exception is granted, execute once in Stripe test mode, and show the signed receipt.
