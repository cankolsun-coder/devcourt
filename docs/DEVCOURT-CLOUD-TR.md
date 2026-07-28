# DevCourt Cloud — Deployment Contract

DevCourt Cloud, local control plane'in birebir kopyası değil; aynı domain modelini durable execution ile taşıyan cloud control plane olarak tasarlanır.

```text
Browser
  │
  ▼
Cloudflare Worker API Gateway
  │
  ├── Durable Object → Case / Job realtime state
  ├── Cloudflare Workflow → durable multi-step execution
  ├── Queue → webhook, notifications, non-blocking events
  ├── R2 → immutable diff, evidence, reports, artifacts
  ├── Sandbox runtime → isolated code execution
  └── Supabase/Postgres → tenant, project, case, policy, usage
```

## DevCourt Cloud ilkeleri
- Tenant sınırı her sorguda ve storage key'de zorunlu.
- Secret değerleri uygulama JSON'una yazılmaz.
- Provider çağrıları trace ID ile ilişkilendirilir.
- Her AI çağrısı usage ledger'a yazılır.
- Her code change immutable artifact olarak saklanır.
- Rewind ve replay için execution input snapshot tutulur.
- Production action L5 yetki seviyesine otomatik geçirilmez.

## Local → Cloud geçiş sözleşmesi
- `JsonEntityStore` → Postgres repository.
- `JobManager` → durable workflow execution.
- SSE → Durable Object WebSocket/SSE gateway.
- local workspace → ephemeral sandbox.
- evidence JSONL → R2 immutable artifact + hash chain.
- n8n webhook → signed event bus adapter.

`infra/cloudflare/worker.mjs` deployment için başlangıç gateway skeleton'ıdır. Gerçek provisioning, Cloudflare ve database credential'larıyla ayrı bir deployment adımıdır; DevCourt local sürümü credential yokken sahte "cloud ready" durumu üretmez.
