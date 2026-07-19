# Tessyr delivery roadmap and launch gates

This roadmap reconciles the PRD, main flows, implementation plan, design specification, and technical specification. It distinguishes the runnable local proof from work that needs external infrastructure, credentials, security review, or customer authorization.

## Current runnable scope — local R0

The repository is a local-only sandbox. It has one simulated procurement agent, a bounded payment grant, deterministic allow/deny/approval decisions, idempotency, revocation, a durable local receipt chain, a web approval inbox, and a bearer-protected MCP entry point.

It does not connect to a payment processor, GitHub, Slack, an identity provider, or public internet listeners. It must not be presented as a production financial control plane.

| Product requirement | Local proof | Current status | Release condition |
| --- | --- | --- | --- |
| Gateway enforcement | MCP tool reaches policy before simulator | Implemented | All future adapters must use the same evaluation and execute boundary. |
| Narrow authority | Amount caps, merchant allowlist, explicit expiry, revocation | Implemented for demo payments | Generalize into versioned grants for each supported action type. |
| Human gate | One-time approval bound to action hash | Implemented in web inbox | Add role eligibility, separation of duties, expiry notifications, and signed approvals. |
| Audit evidence | Append-only local hash chain | Implemented | Add tenant-scoped storage, verification jobs, signed checkpoints, retention, and exports. |
| Agent identity | Local bearer credential, loopback API | Implemented for one local agent | Replace with workload identity and short-lived signed tokens before any shared deployment. |
| Simulated tool lab | Payment simulator | In progress | Add email and recoverable file-deletion simulators plus scripted scenarios. |

## R1 — developer alpha (4–6 weeks)

Goal: a small engineering team can integrate a governed sandbox action in one day.

1. Replace the single demo grant with versioned agent, grant, and policy records.
2. Add strict adapters for Stripe Test Mode and one GitHub App throwaway repository; retain the local simulators for repeatable tests.
3. Add a TypeScript SDK or HTTP middleware that sends signed, timestamped requests and validates the gateway decision before an adapter call.
4. Add workspace roles (Owner, Admin, Approver, Developer, Auditor), searchable receipts, JSON/CSV exports, and policy simulation.
5. Deliver webhook events for approval, denial, expiry, revocation, and integration failure.

Exit criteria:

- All supported adapters fail closed when policy, identity, approval, or receipt persistence is unavailable.
- The same approved action cannot execute twice even across process restarts.
- Every decision and provider outcome is discoverable by receipt ID and exportable without credentials or raw secrets.
- Integration, replay, expiry, and revoke tests run in CI.

## R2 — design-partner beta (2–3 months)

Goal: govern one limited production workflow with a named design partner.

1. Deploy a modular monolith backed by PostgreSQL, Redis, managed object storage, managed KMS, and OpenTelemetry.
2. Introduce OIDC for people, workload identity or short-lived JWTs for agents, tenant isolation, rate limits, and credential rotation.
3. Encrypt and reference connector credentials through a secrets manager; agents never receive provider credentials.
4. Add policy version rollout/rollback, approval groups and escalation, per-agent budgets, retention choices, and SIEM-friendly audit export.
5. Run a threat model, dependency review, incident drill, revocation drill, and independent security review before connecting any production integration.

Exit criteria:

- Organization and environment isolation are enforced in application queries and database policy.
- Production credentials are scoped, revocable, encrypted, and auditable.
- Provider timeouts create an explicit `unknown` execution state; unsafe retries are blocked pending reconciliation.
- A design partner completes a non-production or strictly bounded workflow without custom security bypasses.

## R3 — platform (6–12 months)

Goal: support trustworthy cross-organization actions without weakening the core control boundary.

1. Define portable, versioned agent identity, grant, receipt, and verification formats.
2. Add constrained delegation graphs that can only reduce scope, value, or duration.
3. Add approved partner integrations for payments, communications, developer operations, and merchant or recipient verification.
4. Build dispute evidence, customer-managed key options, regional data choices, advanced retention, and enterprise SSO/SCIM where justified by customers.
5. Establish operational SLOs, adapter certification, incident response, privacy review, and regular external penetration testing.

Exit criteria:

- All cross-organization claims are backed by interoperable verification and documented trust boundaries.
- The platform can demonstrate revocation propagation, receipt verification, and controlled recovery under failure.
- Legal, licensing, privacy, and contractual approvals are complete for each live consequential integration.

## Production launch gates

No live payment, production source-control, or external communication tool should be enabled until all applicable gates pass:

1. A second reviewer approves the threat model and adapter permission scope.
2. The integration uses narrowly scoped, revocable credentials held outside the agent runtime.
3. Authentication, authorization, tenant isolation, audit redaction, rate limits, replay prevention, and fail-closed behavior have automated coverage.
4. Receipt persistence and provider-reconciliation failure paths are tested.
5. An end-to-end revoke and emergency-stop drill has succeeded in the target environment.
6. The customer approves its data retention, privacy, notification, and operational ownership model.
7. The applicable legal, payment-provider, and security obligations have been reviewed by qualified owners.

## Explicit non-claims

Tessyr controls actions only when they use its protected gateway. A grant is not legal authorization, a receipt does not prove a provider completed an action, and a local simulation does not establish production security or compliance.
