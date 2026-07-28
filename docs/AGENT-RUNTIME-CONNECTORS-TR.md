# DevCourt Agent Runtime Connector Kurulumu

## Ollama

```bash
ollama serve
ollama list
```

DevCourt provider policy üzerinden Ollama'yı açın.

Örnek:

```text
Ollama Local
Model: qwen3:8b
Mode: fix + advisory + review
Risk: medium
```

## GA4

Read-only GA4 Data API:

```bash
export DEVCOURT_GA4_PROPERTY_ID=123456789
export DEVCOURT_GA4_ACCESS_TOKEN='...'
```

Runtime dış connector erişimi açık başlatılırsa Analytics Agent GA4 raporu çalıştırabilir.

## CRM

DevCourt v0.9, CRM sağlayıcısına bağımlı kalmadan read-only REST connector sınırı sunar.

```bash
export DEVCOURT_CRM_READ_URL='https://example.com/devcourt/crm/summary'
export DEVCOURT_CRM_READ_TOKEN='...'
```

Endpoint'in read-only bir JSON response döndürmesi beklenir.

Runtime case içinde:

```json
{
  "crmQuery": {
    "segment": "active_30d",
    "from": "2026-07-01",
    "to": "2026-07-28"
  }
}
```

## Marketing

```bash
export DEVCOURT_MARKETING_READ_URL='https://example.com/devcourt/marketing/campaigns'
export DEVCOURT_MARKETING_READ_TOKEN='...'
```

Marketing Agent kampanya verisini read-only alır.

## n8n

Runtime phase event'lerini dış otomasyonlara göndermek için:

```bash
export DEVCOURT_N8N_WEBHOOK_URL='https://n8n.example.com/webhook/devcourt'
export DEVCOURT_N8N_WEBHOOK_SECRET='...'
```

Örnek event:

```text
agent_runtime.evidence
agent_runtime.routing
agent_runtime.execution
agent_runtime.verification
agent_runtime.review
agent_runtime.court
agent_runtime.human_approval
agent_runtime.delivery
agent_runtime.failed
```

n8n tarafında bu event'ler:

- Slack/Teams bildirimleri
- CRM task oluşturma
- e-mail uyarısı
- yönetici approval akışı
- kampanya workflow'u
- ticket açma
- Google Sheets / database kayıtları

için kullanılabilir.

## COSMOSKIN örneği

Bir ürün satışında düşüş tespit edildiğinde ileride şu runtime case oluşturulabilir:

```text
Case: Torriden Serum Sales Drop
Domain: commerce
Risk: medium

Evidence Agents:
- Analytics Agent → GA4 conversion/sessions
- Commerce Research Agent → rakip fiyat/kampanya
- Browser Agent → rakip landing page
- Marketing Agent → kampanya ve teklif analizi
- CRM Agent → repeat purchase / lifecycle sinyali

Repository Agent:
- ürün sayfası / kampanya / SEO değişikliği gerekiyorsa izole workspace

Independent Reviewer:
- değişikliğin doğruluğu

Court:
- kanıt + policy + risk

Human Approval:
- fiyat / kampanya / protected domain

Delivery:
- GitHub PR
```

DevCourt burada kesin neden uydurmaz. Örneğin rakip fiyat düşüşü ile satış düşüşü aynı dönemdeyse bunu **kanıt destekli hipotez** olarak raporlar; nedensellik iddiası için yeterli kanıt yoksa bunu açıkça belirtir.
