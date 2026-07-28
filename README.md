# DevCourt v0.9.0 — Evidence-First Agent Operations OS

DevCourt is an evidence-led, branch-aware AI operations platform for commerce, product, engineering, SEO, CRM, design, growth and release governance.

This release builds on v0.8 and turns the control plane into an evidence-first operations system with a React control plane and fixes the large-case AI failure shown by tasks such as “91 files / missing meta descriptions.” Large jobs are no longer rejected merely because they do not fit in one model request: DevCourt discovers the provider’s effective context window, creates a bounded execution plan, and processes large fixes in sequential batches inside one isolated workspace.


## New in v0.9.0 — DevCourt Agent Runtime

DevCourt now has an explicit multi-agent execution layer:

`Case Engine → Runtime Planner → Skill Graph → Evidence Agents → AI Router → Repository Agent → Verification → Independent Review → Court → Human Approval → GitHub PR → Rewind/Replay`

New runtime capabilities:

- 12 typed agent roles with capability metadata.
- Dependency-aware Skill Graph with execution groups.
- Central Tool Registry with read/write/external/irreversible risk classes.
- Safe Browser Agent HTTP evidence with SSRF/private-network protection.
- Read-only GA4 evidence agent integration.
- Deterministic Commerce Research Agent integration.
- CRM connector boundary that explicitly reports missing configuration instead of inventing data.
- Independent deterministic reviewer plus optional second-model AI review.
- Court input assembled from verification, diff review, rollback and prosecutor evidence.
- Human approval gate before high-risk delivery.
- GitHub branch/commit/tree/PR delivery adapter.
- Persistent runtime execution records and checkpoints.
- Runtime Glass Box UI with execution graph, evidence, tool trace, Court and line-level diff.
- Replay and workspace rewind controls.
- 65 automated tests covering runtime graph, tool approval, Court evidence, delivery and existing platform behavior.

The runtime is intentionally local-first. Cloud durable execution, remote sandboxing, multi-tenant RBAC and production-grade connector secrets remain separate release gates.

## What works in v0.9.0

- React 18 operations control plane served locally by DevCourt.
- Light, dark and system themes with a persistent sidebar control.
- Context-aware AI routing across Ollama, LM Studio, Jan, llama.cpp, LocalAI, custom OpenAI-compatible endpoints and optional Claude providers.
- Automatic provider selection with manual override, provider enable/disable policy, risk limits and budget gates.
- Large-case `Context Planner` with:
  - single-context execution for small work,
  - sequential batched fixes for large file sets,
  - compressed evidence plans for oversized advisory work.
- Actual Ollama model-context discovery through the local model metadata API.
- Branch-specific audits, cases, opportunities, evidence, advisory output and controlled fixes.
- Isolated code-writing workspace with bounded repository tools.
- Async Job Center with live SSE progress, timeline, provider choice, batch progress, cancellation, retry and remediation guidance.
- 12 professional automation profiles with branch, date/time, timezone, scope, severity, score threshold, AI policy, cost ceiling, retry, timeout and concurrency controls.
- 17 built-in `SKILL.md` specialist packs.
- Deterministic P0–P3 backlog, independent prosecutors, release gates and SHA-256 Evidence Ledger.
- Signed and secret-redacted n8n webhook adapter.
- Read-only private GitHub repository and GitHub App foundations.
- **Case Engine:** lifecycle transitions, next actions and cross-source timeline.
- **AI Glass Box:** provider decision, context plan, selected skills, tool calls, token/cost telemetry and safe execution trace.
- **Diff Studio:** file-level and line-level before/after changes with a bounded patch view.
- **Rewind + Replay:** restore retained isolated workspaces and replay the same case through the provider router.
- **Commerce Market Intelligence:** observed offers, effective price, reference-price anomalies and campaign framing analysis.
- **Cloud readiness contract:** local-first runtime with an explicit Cloudflare/Supabase deployment target; no fake cloud-ready state.
- Real elapsed timers and live SSE job updates without global UI locking.

## Requirements

- macOS, Linux or Windows with Node.js 22+
- `npm install` before first launch (React packages are served from local `node_modules`)
- Optional local AI: Ollama, LM Studio, Jan, llama.cpp Server or LocalAI
- Optional cloud AI: Claude Code CLI or Claude Agent SDK

## Clean installation

```bash
cd ~/Downloads
unzip devcourt-v0.8.0.zip
cd devcourt-v0.8.0

npm install
npm test
npm run doctor
npm run platform
```

Open:

```bash
open http://127.0.0.1:4173
```

When port `4173` is occupied:

```bash
PORT=4174 npm run platform
open http://127.0.0.1:4174
```

## Migrate from v0.6.0

Stop the old process first, then run:

```bash
cd ~/Downloads/devcourt-v0.8.0
npm install
npm run migrate:v0.6 -- ~/Downloads/devcourt-v0.6.0
npm test
npm run platform
```

The migration copies supported project, branch, audit, case, opportunity, evidence, provider-policy and automation records. It does not migrate secrets, temporary workspaces or active processes.

## Recommended local AI setup for a 16 GB Mac

```bash
ollama pull qwen3:8b
ollama serve
```

In a second terminal:

```bash
cd ~/Downloads/devcourt-v0.8.0
export DEVCOURT_OLLAMA_MODEL="qwen3:8b"
export DEVCOURT_AI_ROUTING="local_first"
npm run platform
```

Only enable providers that are actually installed and running. Offline LM Studio, Jan, llama.cpp and LocalAI providers are disabled by default in a clean v0.8 profile.

## How a controlled fix runs

1. The operator selects a branch-specific case.
2. DevCourt profiles risk, domain, affected files, estimated context and required tools.
3. The router filters disabled, offline, over-budget, under-capacity or policy-incompatible providers.
4. The Context Planner chooses `single`, `batched_fix` or `compressed_advisory` mode.
5. DevCourt materializes a read-only branch snapshot and creates an isolated writable workspace.
6. Relevant specialist skills are loaded.
7. The selected AI reads and edits only through bounded repository tools.
8. Large work executes batch-by-batch in the same workspace.
9. DevCourt computes the actual diff, checks protected paths and runs allowlisted verification.
10. Prosecutors and the judge evaluate the evidence.
11. The result waits for human review. The source repository and production remain unchanged.

The model cannot directly use unrestricted shell, browse the internet, read `.env`, access private keys, escape the workspace, merge code or deploy production.

## Provider and cost safety

A provider being installed is different from being enabled. Claude providers are disabled by default. Health discovery does not send a model prompt. Usage occurs only when the operator explicitly starts a model test, AI advisory, controlled fix, review, or an automation configured to invoke AI.

Each run records available provider telemetry such as provider, model, reason for selection, task type, duration, token counts, estimated/known cost, fallback and result. DevCourt does not invent missing token or cost values.

## Automation profiles

Built-in profiles:

1. General Health
2. Design & UX
3. Technical SEO
4. CRM & Lifecycle
5. Commerce Journeys
6. Security
7. Performance
8. Test & Regression
9. Accessibility
10. Growth & Campaign
11. Analytics & Measurement
12. Release Readiness

Each automation can define:

- project and source branch,
- once/daily/weekly/monthly/interval cadence,
- timezone, start and end date,
- weekdays or month day,
- included/excluded paths,
- changed-files-only and new-findings-only modes,
- minimum severity and score-drop trigger,
- audit, case creation, advisory and n8n actions,
- provider strategy, cloud opt-in and maximum AI cost,
- timeout, retry and concurrency policy.

The local scheduler runs only while DevCourt is open. A 24/7 commercial deployment still requires durable cloud orchestration.

## n8n adapter

n8n remains an optional integration adapter, not the core court, policy or execution engine.

```bash
export DEVCOURT_N8N_WEBHOOK_URL="https://your-n8n.example/webhook/devcourt"
export DEVCOURT_N8N_WEBHOOK_SECRET="replace-with-a-long-random-secret"
npm run platform
```

Emitted events include:

- `audit.completed`
- `advisory.completed`
- `fix.completed`
- `automation.completed`

Payloads are HMAC-signed and sensitive key names are redacted.

## Verified release status

The packaged release was validated with:

- 55 automated Node.js tests
- syntax checks for the server and React application
- branch snapshot tests
- context planner and 91-file batch routing tests
- provider budget and manual override tests
- platform API and React control-plane contract tests
- Evidence Ledger tamper tests
- GitHub App/JWT and signed webhook tests
- secret and runtime-data hygiene checks

See the downloadable test and doctor reports shipped alongside the ZIP.

## New v0.8 operator workflow

For a controlled fix, the operator can now follow:

`Case → Branch/Commit → Router → Skills → Sandbox → Live Glass Box → Diff → Verification → Court → Rewind/Replay → Human Review`

The UI deliberately keeps the first view simple. Deep implementation details are progressively disclosed in the Job Center, Case detail and Diff Studio instead of being hidden in logs.

## Current boundary

v0.9.0 is a professional local beta, not a finished multi-tenant SaaS. It does not yet:

- deploy a durable cloud runtime or remote sandbox,
- deploy Cloudflare previews,
- provide a hardened remote sandbox,
- run the full Playwright/Lighthouse/axe/Semgrep toolchain,
- send real campaigns, change prices, issue refunds or mutate production data,
- provide multi-tenant accounts, RBAC, billing or a 24/7 cloud scheduler.

The local v0.9 runtime can create a real GitHub branch/commit/PR when the connected project has sufficient GitHub permissions. Cloud deployment, full browser automation and production mutations remain behind explicit connector permissions, deterministic policy, approval and rollback controls.

## Documentation

- `docs/RELEASE-v0.7.0-TR.md`
- `docs/RESEARCH-DIFFERENTIATION-TR.md`
- `docs/AI-PROVIDER-ROUTING-TR.md`
- `docs/AUTOMATION-PROFILES-TR.md`
- `docs/BRANCH-WORKSPACES-TR.md`
- `docs/JOB-OBSERVABILITY-TR.md`
- `docs/security-model.md`
- `docs/FAZ1-FAZ10-ROADMAP-TR.md`
- `docs/DEVCOURT-CLOUD-TR.md`
- `docs/AGENT-RUNTIME-ARCHITECTURE-TR.md`
- `docs/AGENT-RUNTIME-IMPLEMENTATION-PLAN-TR.md`
- `docs/RESEARCH-AGENT-RUNTIME-2026-TR.md`
- `docs/AGENT-RUNTIME-CONNECTORS-TR.md`

## v0.9.1 Agent Runtime additions

DevCourt v0.9.1 adds:

- full before/after change artifacts and execution manifests
- line-level Diff Studio plus full-file artifact inspection
- explicit GitHub delivery transaction: base ref → tree → commit → push/ref update → PR
- delivery step trace in Agent Runtime Glass Box
- retained isolated workspace paths and rewind/replay support
- native Brevo, Shopify, Search Console, Google Ads, Meta Ads, iyzico and Supabase connectors
- native Playwright Browser Agent with host allowlist, screenshots and trace artifacts
- Payment Analytics Agent
- native connector test and query APIs

See:

- `docs/RELEASE-v0.9.1-TR.md`
- `docs/CONNECTORS-v0.9.1-TR.md`
- `.env.example`
