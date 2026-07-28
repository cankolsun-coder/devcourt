# DevCourt v0.9.0 — Agent Runtime Release

## Ana hedef

DevCourt'un Case Engine ve Controlled Fix katmanlarını gerçek bir multi-agent execution runtime'a taşımak.

## Uygulanan mimari

```text
Case Engine
→ Runtime Planner
→ Skill Graph
→ Evidence Agents
→ AI Router
→ Repository Agent
→ Verification Agent
→ Independent Reviewer
→ Court Agent
→ Human Approval
→ GitHub PR Delivery
→ Rewind / Replay
```

## Yeni backend modülleri

- `src/agent-runtime/contracts.mjs`
- `src/agent-runtime/agent-catalog.mjs`
- `src/agent-runtime/skill-graph.mjs`
- `src/agent-runtime/tool-registry.mjs`
- `src/agent-runtime/checkpoint-store.mjs`
- `src/agent-runtime/runtime-analysis.mjs`
- `src/agent-runtime/runtime.mjs`
- `src/agent-runtime/delivery-service.mjs`
- `src/integrations/read-only-json-connector.mjs`

## Yeni agent rolleri

1. Runtime Planner
2. Repository Agent
3. Browser Agent
4. Analytics Agent
5. Commerce Research Agent
6. CRM Agent
7. Marketing Agent
8. Verification Agent
9. Independent Reviewer
10. Court Agent
11. Delivery Agent
12. Rollback Agent

## Yeni UI

- Agent Runtime ana ekranı
- execution pipeline
- active/waiting/PR-ready metrikleri
- agent registry
- vaka seçerek runtime başlatma
- deterministic veya AI reviewer seçimi
- external evidence opt-in
- execution history
- Glass Box detail
- Skill Graph görünümü
- Evidence Ledger görünümü
- AI/Tool Trace
- line-level diff
- Court sonucu
- human approval
- GitHub PR delivery
- rewind
- replay

## Güvenlik

- external tools explicit opt-in
- Browser Agent HTTPS + private network engeli
- protected path policy
- high/critical human approval
- automatic merge kapalı
- production mutation yok
- token ve secret redaction
- GitHub delivery yalnızca explicit delivery adımıyla

## Connector'lar

Hazır:

- Ollama / mevcut AI provider routing
- GA4 read-only
- Commerce market analysis
- Browser safe fetch
- generic CRM read-only endpoint
- generic Marketing read-only endpoint
- n8n runtime phase events
- GitHub PR delivery

## Test sonucu

```text
66 tests
66 pass
0 fail
0 skipped
```

## Doctor

`npm run doctor` platform altyapısını doğrular.

`npm run agent-runtime:doctor` Agent Runtime agent catalog, tool registry ve skill graph'i doğrular.

## Bilinçli sınırlar

v0.9.0 henüz production SaaS değildir.

Eksik/sonraki katmanlar:

- durable cloud workflow
- remote ephemeral sandbox
- full Playwright browser execution
- Lighthouse/axe/Semgrep native execution
- multi-tenant RBAC
- billing
- managed secret store
- native CRM providers
- native Ads providers
- native Search Console connector
- full Business Twin / Evidence Graph

Bu özellikler v0.9.1 → v1.0 roadmap'inde ayrı release gate'leri olarak planlanmıştır.
