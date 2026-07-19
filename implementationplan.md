# Tessyr implementation plan

## 1. Delivery approach

Build Tessyr as a narrow control plane before treating it as a broad identity platform. The first release should prove one hard property: an agent cannot execute a governed action unless the policy decision permits it.

The initial integration is an MCP-compatible tool gateway with three actions:

1. `stripe.create_payment` in Stripe sandbox.
2. `github.create_issue` in a dedicated private test repository.
3. `slack.chat_postMessage` in a dedicated test workspace or a simulated adapter.

The release does not require real money, production repositories, customer data, or broad OAuth permissions.

## 2. Scope by release

### R0: hackathon proof, 2-4 days

**Goal:** show deterministic enforcement, human approval, and an auditable receipt.

| Area | Deliverable |
|---|---|
| Agent | One scripted agent that requests actions through a gateway. |
| Policy | JSON policy with amount cap, permitted merchant list, expiry, and approval threshold. |
| Gateway | `POST /v1/decisions` endpoint that returns allow, deny, or approval_required. |
| Approval | Web page or Slack-like screen for Approve once and Deny. |
| Tool | Simulated payment adapter; Stripe sandbox if time permits. |
| Receipt | Append-only event record and simple receipt detail page. |
| Demo | $1,800 payment blocked, policy changed or one-time approval granted, $950 payment allowed. |

**Out of scope:** cross-company verification, billing, live deployment guarantees, delegated subagents, reputation scores, legal signing, and real card credentials.

### R1: developer alpha, 4-6 weeks

**Goal:** let a small engineering team integrate one governed tool in a day.

- TypeScript SDK with middleware for tool calls.
- Signed short-lived grants.
- Agent, policy, grant, and receipt APIs.
- Web dashboard for agents, grants, approvals, and receipts.
- Real Stripe sandbox plus one GitHub App integration.
- Policy simulation endpoint and UI.
- Workspace roles: Owner, Admin, Approver, Developer, Auditor.
- Webhook notifications for approval requested, blocked, approval expired, and grant revoked.
- Audit export as JSON/CSV.

### R2: design partner beta, 2-3 months

**Goal:** safely govern a limited production workflow with one design partner.

- OAuth / service-account connector vault.
- Scoped, encrypted credential exchange at execution time.
- Policy versioning, rollout, and rollback.
- Approval groups and escalation paths.
- Rate limits, idempotency, replay prevention, and per-agent budgets.
- OpenTelemetry traces and SIEM export.
- Data retention controls and regional storage choice.
- SSO, SCIM-lite user provisioning, and stronger role controls where needed.

### R3: platform, 6-12 months

**Goal:** enable trustworthy cross-organization agent actions.

- Portable agent identity and verifiable grant/receipt format.
- Delegation graph with bounded depth.
- Merchant or recipient verification API.
- Payment authorization partner integration.
- Policy templates for finance, customer support, and developer operations.
- Dispute evidence workflow.

## 3. Workstreams and dependency order

```mermaid
flowchart LR
  A[Canonical action intent] --> B[Policy evaluator]
  B --> C[Approval service]
  B --> D[Execution gateway]
  C --> D
  D --> E[Receipt ledger]
  E --> F[Dashboard and exports]
  G[Identity and grants] --> B
  G --> C
```

| Order | Workstream | Depends on | Exit criterion |
|---:|---|---|---|
| 1 | Canonical intent schema | None | A tool action can be normalized and hashed. |
| 2 | Policy evaluator | Intent schema | Same request reliably returns same decision. |
| 3 | Grant management | Policy evaluator | Scope, limit, expiry, and revoke state affect decisions. |
| 4 | Approval service | Decision model | An exact action can be approved once, denied, or expire. |
| 5 | Execution gateway | Decision + approval | Adapters execute only after valid allow decision. |
| 6 | Receipt ledger | All prior | Full chain can be reconstructed by receipt ID. |
| 7 | Dashboard | APIs and ledger | Operators can understand and test the system without raw logs. |
| 8 | Integrations | Gateway | Stripe sandbox and GitHub test repo work end to end. |

## 4. Recommended team split

For a hackathon, two builders can ship R0.

| Role | Primary ownership |
|---|---|
| Builder 1 | Policy evaluator, schema, APIs, receipt ledger, tool gateway |
| Builder 2 | Dashboard, approval surface, demo state, integration mocks |

For R1, add a product/security engineer responsible for credentials, threat modeling, permission review, and operational controls.

## 5. Sprint plan

### Sprint 0: decisions before code, 1 day

- Confirm canonical `ActionIntent` fields.
- Define three policy outcomes and error contract.
- Pick one demo action and its exact failure case.
- Write five acceptance tests before UI work.
- Create a local-only development environment with fake credentials.

### Sprint 1: decision loop, 1 week

- Create agent and grant records.
- Implement policy evaluation for amount, merchant, expiry, and required approval.
- Build decision endpoint and idempotency key handling.
- Persist receipt events with hash chaining.
- Add automated unit tests for policy branches.

### Sprint 2: human gate and dashboard, 1 week

- Build pending approval list and exact-action approval drawer.
- Bind approval to intent hash, approver identity, and expiry.
- Build receipt detail and export JSON.
- Add deny and revoke actions.
- Run usability test with one engineer and one non-engineer.

### Sprint 3: real sandbox connector, 1 week

- Add Stripe sandbox adapter using test-only credentials.
- Enforce decision gateway before adapter execution.
- Simulate success, decline, timeout, and duplicate callback.
- Add GitHub private-repository adapter if capacity remains.
- Add integration health status.

### Sprint 4: hardening and design partners, 1-2 weeks

- Add structured logging, trace IDs, metrics, and alerting.
- Add rate limits, replay defenses, grant revocation cache, and secret rotation procedure.
- Create a threat-model document and operational runbook.
- Conduct three design-partner sessions using a real but non-production workflow.

## 6. Acceptance criteria

### Policy and execution

- A payment below the grant limit and for an approved merchant returns `ALLOW`.
- A payment above the grant limit returns `DENY` and the adapter does not run.
- An action requiring review returns `APPROVAL_REQUIRED` with an expiry.
- A changed payload after approval is blocked and requires a fresh approval.
- A revoked or expired grant blocks the action even when the agent holds an old token.
- Repeating the same action ID cannot trigger a second external execution.

### Approval

- The approval screen shows agent, tool, target, amount, policy reason, request hash, and expiry.
- An approver can approve once, deny, or let the request expire.
- Only eligible approvers can issue a valid approval.
- Approval action is logged as a receipt event.

### Auditability

- Every final decision has a receipt ID.
- Receipt data reconstructs intent, grant, policy version, approvals, execution attempt, and outcome.
- A user can export a receipt without exposing secrets or raw access tokens.

### Security

- The model never receives long-lived provider credentials.
- The execution adapter refuses requests without a signed, valid decision token.
- Unknown policy state and evaluator timeout fail closed.
- Sandbox and production credentials are isolated by environment.

## 7. Test matrix

| Test | Method | Expected result |
|---|---|---|
| Unit: amount rule | Pure function | Deterministic allow/deny result. |
| Unit: expiry | Frozen clock | Expired grant blocks. |
| Unit: approval binding | Change one payload field | Prior approval invalidates. |
| Integration: payment sandbox | Stripe sandbox | Test payment only after allow. |
| Integration: callback duplicate | Repeat webhook | One receipt, one execution. |
| Integration: gateway outage | Disable evaluator | Fail closed; no tool call. |
| Adversarial: prompt injection | Agent tries to call a disallowed tool | Gateway blocks based on action, not prompt. |
| Adversarial: delegated agent | Nested request beyond depth | Decision denies or requires new grant. |
| Usability: approval | Five-minute moderated test | User correctly identifies impact and policy reason. |

## 8. Metrics

Track only metrics that prove safety, adoption, or operational value.

| Metric | Why it matters |
|---|---|
| Governed actions per active agent | Shows whether the control plane sits on the execution path. |
| Median decision latency | The policy layer must not make normal actions unusable. |
| Approval completion time | Indicates whether the human gate fits operations. |
| Blocked actions by policy type | Shows where authority rules are catching risk or causing friction. |
| Grant revocation propagation time | Measures safety after a user withdraws authority. |
| Duplicate execution rate | Must remain zero for idempotent actions. |
| Integration time to first governed action | Measures developer adoption friction. |

## 9. Launch gates

Do not connect a production tool until all of these are true:

- Threat model reviewed by someone other than the primary implementer.
- Policies fail closed for missing data, timeouts, and unknown tools.
- Decision token and approval binding are verified by automated tests.
- Receipt export excludes secrets and personally sensitive fields by default.
- At least one rollback/revocation drill has been executed end to end.
- Production integration uses narrowly scoped, revocable credentials.

## 10. Decisions to defer

These are valid future ideas, but they slow the core proof:

- Blockchain or public ledger architecture.
- A generalized agent reputation score.
- Autonomous negotiation or contracting.
- Complex multi-agent orchestration UI.
- Broad marketplace discovery.
- Native mobile apps.
- Enterprise compliance claims before evidence exists.
