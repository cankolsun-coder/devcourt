# Architecture

## Product boundary

DevCourt is the control plane. Customer repositories remain in GitHub. Code execution happens only inside isolated task sandboxes. Production credentials are not mounted by default.

## Layers

1. **Control Plane** — organizations, projects, policies, cases, approvals, usage.
2. **Durable Orchestrator** — explicit case state machine and retriable workflow steps.
3. **Agent Runtime** — provider-neutral planner, builder, prosecutor, evidence verifier, judge.
4. **Sandbox Runtime** — isolated repository checkout, commands, tests, and previews.
5. **Policy Engine** — deterministic path, command, risk, evidence, and approval rules.
6. **Evidence Engine** — immutable test results, screenshots, logs, diffs, and scan reports.
7. **Court Engine** — combines deterministic gates and independent reviews into a verdict.
8. **Integration Layer** — GitHub App, Cloudflare, Supabase, n8n, Slack, email.

## Authority hierarchy

1. Security and deterministic policy gates
2. Required automated test results
3. Human approval requirements
4. Evidence verifier
5. Judge agent recommendation
6. Builder agent claims

The lower layer can never override a higher layer.

## Planned Cloudflare topology

- Workers: API and webhook gateway
- Workflows: durable multi-step case execution
- Agents SDK / Durable Objects: per-case realtime state
- Sandbox SDK: isolated code execution and previews
- R2: immutable evidence artifacts
- Queues: non-blocking event processing
- Supabase Postgres through Hyperdrive: product control-plane data
