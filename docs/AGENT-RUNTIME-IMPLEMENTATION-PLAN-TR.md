# DevCourt Agent Runtime — Uygulama Yol Haritası

## Faz A — v0.9 Runtime Core

Durum: **uygulandı**

- Agent Runtime execution modeli
- Agent catalog
- Skill Graph
- Tool Registry
- Evidence agents için connector sınırları
- Repository Agent orchestration
- Verification Agent
- Independent Reviewer
- Court entegrasyonu
- Human Approval state
- GitHub PR delivery adapter
- Rewind / Replay
- Runtime execution API
- Agent Runtime React ekranı
- Glass Box execution detail
- 65 otomatik test

## Faz B — v0.9.1 Connector Expansion

Sıradaki teknik hedefler:

1. CRM connector abstraction
2. Brevo connector
3. Shopify / e-commerce connector
4. Google Search Console connector
5. Google Ads read-only connector
6. Meta Ads read-only connector
7. Stripe / Iyzico read-only financial signals
8. Supabase read-only analytics connector
9. Browser Agent için Playwright engine
10. Screenshot + DOM evidence

## Faz C — v0.9.2 Agent Memory

- project memory
- branch memory
- case memory
- organization playbooks
- successful fix patterns
- failed execution patterns
- provider performance memory
- cost/quality memory

Memory hiçbir zaman deterministik evidence yerine geçmez.

## Faz D — v0.10 Durable Runtime

- persistent execution state
- resumable jobs
- crash recovery
- retry policies
- idempotency keys
- pause/resume
- approval interrupts
- checkpoint branching
- execution replay from checkpoint

## Faz E — v0.10 Agent Evaluation

Her agent için evaluation suite:

- task success
- evidence correctness
- hallucination rate
- tool efficiency
- token efficiency
- cost per successful task
- regression rate
- human override rate

Provider router artık sadece model kalitesine değil, **DevCourt'un kendi geçmiş performansına** göre seçim yapacak.

## Faz F — v0.11 Business Twin

COSMOSKIN için:

```text
GitHub
GA4
Search Console
Product Catalog
Stock
Orders
CRM
Email
Ads
Competitors
Prices
Campaigns
Reviews
```

tek Evidence Graph içinde ilişkilendirilecek.

Örnek:

```text
Sales Drop
 ↓
Traffic -18%
 ↓
Organic CTR -11%
 ↓
Competitor Price -22%
 ↓
Competitor Campaign Detected
 ↓
COSMOSKIN Conversion -7%
 ↓
Stock Normal
 ↓
Checkout Healthy
```

Sonuç:

> Satış düşüşünün ana hipotezi teknik hata değil, rakip fiyat/kampanya baskısıdır.

Bu hipotez kanıt ağırlığı ile raporlanır; kesin gerçek gibi sunulmaz.

## Faz G — v1.0 DevCourt Cloud

Local Runtime ile aynı domain modelini koruyan cloud control plane:

- API Gateway
- durable workflow
- queue
- realtime state
- immutable evidence storage
- ephemeral sandbox
- Postgres
- multi-tenant RBAC
- billing

Local-first ve cloud runtime aynı execution contract'ı kullanmalıdır.
