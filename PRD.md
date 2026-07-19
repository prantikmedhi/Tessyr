# Tessyr product requirements document

## 1. Product summary

Tessyr is an authority layer for AI agents. It sits between an agent and consequential tools such as payments, email, source control, CRM, and cloud operations. Before a tool call runs, Tessyr checks who the agent is, what authority it has, the current policy, and whether a person must approve the action.

The product produces a tamper-evident receipt for every decision. A receipt records the request, the authority used, the policy version, the decision, any approver, the executed action, and the resulting evidence.

Tessyr does not decide whether a business action is wise. It enforces the authority a customer has already defined.

### One-line description

Give AI agents bounded authority to act, and prove why each action was allowed, denied, or escalated.

### Initial wedge

MCP tool calls for finance and operations agents. The first supported actions are simulated payments, refunds, and vendor-data changes in a controlled environment. The same control plane must work for email and GitHub-style tools so the product proves it is generalizable.

## 2. The problem

AI agents are moving past drafting text. They can call tools that spend money, send external messages, change records, deploy code, and delete data. Existing access controls usually assume a human user is directly operating a product. An agent often inherits a broad API key, a shared account, or a long-lived OAuth token.

That creates four practical failures:

1. Teams cannot express narrow authority. “This agent may pay this vendor up to $1,000 before Friday” becomes a broad payment credential plus a prompt instruction.
2. Teams cannot reliably enforce approval. A model may be told to ask first, but the tool itself has no independent requirement to stop.
3. Security and finance teams cannot reconstruct a decision after the fact. They can see that an API key made a call, not the delegated authority, policy, and approval behind it.
4. Teams delay useful automation because the downside of one incorrect action is too high.

The product must turn informal instructions into enforceable, short-lived authority and make the enforcement visible to both operators and auditors.

## 3. Target customer and users

### Ideal customer profile

The first customers are companies deploying internal or customer-facing agents that can trigger consequential operations. They have at least one of the following:

- an agent that creates payments, refunds, invoices, purchase orders, or vendor changes;
- an agent that sends external communications or changes CRM records;
- an agent that uses MCP tools, service accounts, or OAuth connections across multiple systems;
- a security, finance, or operations owner who must approve actions above a defined risk threshold.

The initial focus is B2B software companies, fintech operations teams, agencies with purchasing workflows, and platform teams building agent products. A five-person startup with only chat-based agents is not the first buyer unless it has a live spending or production workflow.

### Economic buyer

The economic buyer is usually the head of engineering, security leader, finance operations lead, or product leader responsible for an agent platform. The daily user is an agent developer or operations manager.

### Primary personas

| Persona | Need | Success condition |
| --- | --- | --- |
| Agent developer | Add controls without rebuilding every integration | A tool call is checked with one SDK or MCP wrapper and has predictable results |
| Policy owner | Define what a named agent may do | Policies are readable, testable, versioned, and easy to revoke |
| Approver | Review exceptional actions quickly | The request has enough context to approve or deny in seconds |
| Finance or operations lead | Let useful tasks run while keeping spend bounded | Routine actions complete; exceptions are visible before money moves |
| Security or audit reviewer | Investigate and prove what happened | Each action has a complete, exportable chain of authority and evidence |

## 4. Jobs to be done

### Functional jobs

- When I give an agent access to a tool, I want to limit the exact actions, counterparties, amount, time window, and delegation rights so it cannot exceed my intent.
- When an action exceeds a rule, I want the agent to pause and request the right person’s approval instead of failing silently or proceeding anyway.
- When an incident occurs, I want to show who authorized an action and which policy allowed it without reconstructing logs by hand.
- When a contractor, employee, or agent changes role, I want to revoke authority immediately without rotating every connected credential.

### Emotional jobs

- I want to ship automation without feeling that a model has a blank cheque.
- I want a clear answer when leadership asks, “Who allowed this?”
- I want approval requests to be specific enough that I can say yes confidently.

## 5. Product goals

### Goals for v1

1. Intercept every supported MCP tool call before execution.
2. Authenticate a workload or agent identity distinct from the human or service account that created it.
3. Evaluate scoped authority grants and deterministic policies in under 300 ms p95, excluding the destination tool call.
4. Support allow, deny, and require-approval decisions.
5. Deliver an approval request to a web inbox and Slack test workspace, then resume or reject the paused action after a signed decision.
6. Write an immutable receipt for every evaluated request, including denied requests.
7. Provide a test console that simulates payments and demonstrates five failure cases without real money or production credentials.
8. Let an administrator revoke an agent or grant and have later requests fail immediately.

### Product principles

- Enforcement is independent of the model prompt. The tool wrapper must reject a call when Tessyr denies it.
- Authority is least-privilege by default. A grant starts with a specific scope and expiry.
- Policy outcomes are deterministic. The same request and policy version produce the same decision.
- Humans retain control for actions a policy marks as approval-only.
- Audit data is useful only when it connects the requested action to an identity, a grant, a policy, and an outcome.
- The initial product must be easy to test with synthetic tools before it touches live systems.

## 6. Non-goals

The initial release will not:

- replace IAM, OAuth providers, payment processors, SIEM products, or contract-signing products;
- determine business intent from a conversation without a customer-defined policy or grant;
- make autonomous decisions about hiring, lending, medical care, law enforcement, or regulated eligibility;
- provide a universal marketplace or reputation score for agents;
- guarantee that a destination system correctly executes an allowed command;
- support irreversible production changes without an explicit customer integration and approval design;
- store raw secrets from connected services when a scoped token or delegated credential can be used instead.

## 7. Core product model

Tessyr operates on six connected objects.

| Object | Definition |
| --- | --- |
| Principal | A human, service, organization, or agent with a verified identifier |
| Agent identity | A non-human principal that signs requests and has an owner |
| Authority grant | A short-lived delegation from an owner or policy authority to an agent |
| Policy | Deterministic rules that constrain an action beyond the grant |
| Action request | A normalized request to call a named tool with declared parameters and risk context |
| Receipt | A signed, append-only record of evaluation, approval, execution, and outcome |

### Authority grant fields

Each grant must include:

- grant ID and issuer ID;
- subject agent ID;
- permitted tools and action types;
- parameter constraints, such as amount, currency, merchant or vendor allowlist, repository, recipient domain, or data classification;
- aggregate limits, such as per-action and daily spend;
- issue time and expiry;
- approval requirements;
- delegation rule: prohibited, one-hop, or named delegate list;
- revocation state;
- signature from the issuer or organization policy authority.

### Decision states

| State | Meaning |
| --- | --- |
| Allowed | Request satisfied grant and policy. The wrapper may call the destination tool. |
| Denied | Request violated a grant, policy, revocation, expiry, signature check, or schema validation. The wrapper must not call the tool. |
| Approval required | The action may proceed only after a specified approver accepts the exact action payload before expiry. |
| Expired | An approval or request timed out. The wrapper must not retry without a new evaluation. |
| Executed | The destination tool returned a successful execution response. |
| Execution failed | Tessyr allowed the call, but the destination tool failed or did not provide required evidence. |

## 8. User journeys

### Journey A: Configure bounded payment authority

1. An operations lead creates an agent identity named `procurement-agent`.
2. They create a grant: pay approved vendors up to $1,000 per transaction, $3,000 per day, until 18:00 Friday. Contract signature and new vendor creation require approval.
3. Tessyr signs and stores the grant.
4. The agent receives a credential that can request decisions but cannot bypass the Tessyr wrapper.
5. The operations lead tests the grant against sample requests in the console.

### Journey B: Allow a routine action

1. The agent requests `payment.create` for $950 to an approved vendor.
2. The MCP wrapper normalizes the parameters and asks Tessyr to evaluate them.
3. Tessyr verifies identity, grant signature, expiry, vendor, amount, daily limit, and policy version.
4. Tessyr returns `Allowed` plus a decision ID.
5. The wrapper executes the sandbox payment tool.
6. Tessyr links the sandbox transaction ID to the receipt and marks it `Executed`.

### Journey C: Escalate a risky action

1. The agent requests a $1,800 payment.
2. The rule says transactions above $1,000 need approval.
3. Tessyr returns `Approval required` and creates an approval request with the exact merchant, amount, currency, reason, supporting documents, and expiry.
4. The approver accepts or denies in the web inbox or Slack.
5. A signed approval is bound to the exact normalized request hash. It cannot be replayed for another amount or merchant.
6. The wrapper resumes only if the approval remains valid. Tessyr writes the final result to the receipt.

### Journey D: Investigate an action

1. A finance reviewer opens a receipt from the activity feed.
2. They see the agent, its owner, grant, policy version, approval record, request payload hash, tool result, and timestamps.
3. They export a JSON or PDF-compatible evidence package for review.

## 9. Functional requirements

### 9.1 Identity and tenancy

- Organizations must have isolated tenants, members, roles, and environments.
- An administrator can create, rotate, disable, and revoke agent identities.
- Each agent identity must be owned by a human or organization policy authority.
- Every request must include an agent identity, tenant ID, request ID, timestamp, nonce, and signed payload.
- The system must reject requests with an invalid signature, expired timestamp, duplicate nonce, or tenant mismatch.
- v1 may use Ed25519 key pairs. Private keys must never be displayed after creation. Support secure export only for local development keys.

### 9.2 Grants and policies

- An administrator can create grants through the web console and API.
- The console must provide templates for payment, email, GitHub, and generic MCP tools.
- A grant must use an explicit expiry; permanent grants are not permitted in v1.
- A policy evaluation must receive a normalized, schema-validated action payload.
- Policies must support action allowlists, amount caps, aggregate spend caps, counterparties, recipient domains, time windows, environments, approval thresholds, and deny rules.
- Policy precedence must be documented: hard platform constraints, tenant deny rules, grant constraints, then allow rules. A deny always wins.
- Every policy and grant change must create a new immutable version and audit event.
- Revocation must take effect for future decisions within 10 seconds.

### 9.3 MCP enforcement gateway

- Provide an MCP server/wrapper that exposes protected tools to an agent.
- The gateway must validate the tool name and parameter schema before sending an evaluation request.
- The gateway must enforce Tessyr’s response locally. A `Denied`, `Approval required`, or `Expired` result cannot reach the destination tool.
- The gateway must pass a decision ID and idempotency key to the destination adapter.
- The gateway must support adapters for a local payment simulator, local email simulator, and local file/GitHub-style action simulator.
- The gateway must return clear machine-readable errors, including reason code and receipt ID, without leaking policy internals to an untrusted agent.

### 9.4 Approval workflow

- An approval request must show the exact action, normalized parameters, risk reason, requester, policy, expiry, and available evidence.
- Approvers can allow once, deny, or allow with a lower cap only if the policy permits modification.
- Every approval must bind to a request hash, approver identity, timestamp, and expiry.
- Approval decisions must be irreversible in the receipt history. A later revocation may prevent execution if the action has not run.
- v1 must support the web inbox. Slack is optional but preferred for the hackathon demo.
- The product must log abandoned, expired, and superseded approval requests.

### 9.5 Receipts and audit

- A receipt is created for every evaluation attempt.
- Receipts must contain request metadata, identity chain, grant ID/version, policy ID/version, decision, reason codes, approval chain, execution evidence, and integrity hash.
- Receipt records are append-only. Corrections appear as linked events, not edits.
- Users can filter receipts by agent, tool, decision, date, approver, and correlation ID.
- Users can export selected receipts as JSON and CSV in v1.
- The system must retain receipts for the configured retention period. Default: 12 months for paid tenants, 30 days for trial tenants.

### 9.6 Simulation and testing

- A demo tenant must start with a simulated procurement agent, a sample policy, and sample tools.
- The console must offer repeatable test scenarios: under limit, over limit, blocked counterparty, expired grant, approval required, and approval replay attempt.
- Simulated payment results must clearly say that no funds moved.
- Developers must be able to run policy tests in CI through an API or CLI before deploying an agent.

## 10. Non-functional requirements

### Security

- Encrypt data in transit and at rest.
- Do not log access tokens, private keys, card data, full payment account data, or raw secrets.
- Separate production, staging, and demo tenants.
- Use idempotency keys for execution to prevent duplicate charges or writes after retries.
- Rate limit evaluation and approval endpoints.
- Store audit records in an append-only design with hash chaining or an equivalent tamper-evidence mechanism.
- Perform threat modeling before connecting any live payment provider.

### Reliability and performance

- Policy evaluation p95: less than 300 ms for standard rules.
- Receipt creation must not be lost if the downstream tool is unavailable.
- The gateway must fail closed for protected actions if Tessyr is unavailable, unless a tenant explicitly configures an emergency policy.
- Approval notifications should reach the web inbox immediately and Slack within 30 seconds where configured.
- Execution retries must be safe, bounded, and visible in the receipt.

### Privacy and compliance

- Tenant administrators can configure retention and export data.
- V1 must minimize action payload storage where possible and allow selective field redaction in the UI.
- The product must state that it is not a substitute for legal authorization, regulated payment licensing, or customer security controls.

## 11. MVP scope

The MVP is a working authority gateway, not an enterprise identity suite.

### Must ship

- Web console with tenant, agent, grant, policy, approvals, and receipts views.
- Agent identity creation with signed requests.
- Grant builder for a payment action and generic tool-action constraints.
- Policy engine for caps, allowlisted counterparties, expiry, and human approval threshold.
- MCP gateway that protects three simulated tools: create payment, send email, and delete file.
- Approval inbox with approve once and deny actions.
- Append-only receipt timeline.
- Six scripted demo scenarios and a resettable demo workspace.

### Nice to have

- Slack approval action.
- GitHub App adapter pointing only to a throwaway private repository.
- Stripe Test Mode adapter with no live keys.
- Policy-as-code file import and CI testing command.

### Explicitly deferred

- Live-bank payments and card issuance.
- Multi-party delegation across organizations.
- Natural-language policy authoring without review.
- Autonomous negotiation of permissions.
- Custom policy languages beyond the initial rule schema.
- Formal compliance certifications.

## 12. Success metrics

### Product activation

- Time from workspace creation to first protected simulated action: under 15 minutes.
- Percentage of new workspaces that complete three test scenarios: 60% or more.
- Percentage of test users who view a receipt after an action: 70% or more.

### Product quality

- Unauthorized simulated actions reaching a protected tool: 0.
- Duplicate execution from the same approved request: 0.
- Evaluation p95 below 300 ms for the demo and baseline hosted deployment.
- Receipt completeness for supported actions: 100%.

### Early commercial signal

- Five design partners run a real workflow in a sandbox or non-production environment.
- At least three agree that authority limits or approval gates solve a present deployment blocker.
- At least two convert to a paid pilot after the prototype period.

### Anti-metrics

- Total agent calls is not proof of value.
- Number of policies created is not proof that policies are understandable.
- Approval volume should not grow unchecked; a good product leaves routine, low-risk work autonomous.

## 13. Monetization hypothesis

Start with a paid pilot for one consequential workflow. Price for control and audit, not for generic model usage.

| Plan | Target | Indicative price | Includes |
| --- | --- | --- | --- |
| Builder | Individual developers and hackathon evaluation | Free | Demo tenant, simulated tools, limited receipts |
| Team | Small companies running internal agents | $299 to $999 per month | Named agents, policy testing, approval inbox, 12-month receipts |
| Business | Finance, operations, or platform teams | Custom, starting around $2,500 per month | SSO, extended retention, support, custom adapters, audit export |

Usage pricing may later apply to evaluated actions, but it should not punish customers for denying risky requests. Charge for active protected agents and advanced governance rather than every blocked call.

## 14. Risks and mitigations

| Risk | Why it matters | Mitigation |
| --- | --- | --- |
| Customers treat a policy as a substitute for judgment | An allowed action can still be commercially wrong | Make scope and caveats explicit; keep high-risk actions approval-only by default |
| The gateway can be bypassed | The product becomes theatre if an agent retains direct credentials | Require protected credentials behind adapters; detect direct tool usage where integrations permit; document threat boundaries |
| Policy configuration is confusing | A complex rule system causes mistakes or abandonment | Start with narrow templates, visual test cases, dry runs, and readable explanations |
| Approval latency blocks operations | Teams disable controls if approvals take too long | Use threshold design, expiry, delegation to an on-call approver, and clear queue status |
| Receipt evidence is incomplete | Audit value collapses if tool outcomes are missing | Require adapters to return execution evidence; mark outcome unknown when evidence is absent |
| Sensitive data enters logs | Receipts may contain names, transaction details, or prompts | Field-level redaction, data minimization, encryption, and retention controls |
| Category competition is crowded | Major cloud and identity vendors can bundle basic controls | Win the MCP and action-receipt workflow first, with fast integration and operator-friendly UX |
| Live financial activity increases regulatory exposure | Money movement has licensing, fraud, and liability issues | Use simulations and processor test modes in v1; partner with licensed providers before live workflows |

## 15. Open questions

1. Should the product use customer-managed keys for high-security tenants, or start with managed keys only?
2. Which first live adapter has the best pull: Stripe Test Mode, GitHub, Slack, or a procurement platform?
3. How much action payload should be stored in a receipt versus hashed with a customer-controlled evidence pointer?
4. Which approval changes are safe to allow? Lowering a cap may be useful; changing a recipient should always create a fresh request.
5. What emergency override is acceptable during an outage, and how should it be reported afterward?
6. Should policy rules be expressed as JSON only in v1, or offer a constrained natural-language form that compiles into visible rules?

## 16. Launch criteria

Tessyr is ready for a controlled pilot when:

- the six demo cases are repeatable and the protected tool is never called after a denial;
- the team can explain an allowed, denied, and approved action entirely from a receipt;
- revocation takes effect in a tested time window;
- the threat model identifies where direct credentials could bypass the gateway;
- at least one design partner can map a real agent workflow to a grant, policy, and approval model without custom engineering.

The first public claim should be narrow: Tessyr controls and records actions performed through its protected gateway. It should not claim to secure every agent or every tool a customer uses.
