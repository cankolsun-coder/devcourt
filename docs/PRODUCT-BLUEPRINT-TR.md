# DevCourt Ürün Mimarisi ve Ticarileştirme Planı

## Ürün kategorisi

DevCourt genel amaçlı bir “her şeyi yapan bot” olarak değil, **AI Commerce Operations & Engineering OS** olarak konumlanmalıdır. İlk dikey alan e-ticaret olmalıdır; çünkü ürün, sipariş–stok–kampanya–CRM–tasarım–kod–release zincirini birlikte kanıtlayarak klasik coding agent'lardan ayrılır.

## Beş ürün düzlemi

1. **Engineering:** repository audit, code generation, tests, security, PR, preview.
2. **Commerce Operations:** catalog, stock, cart, checkout, orders, shipping, returns, refunds.
3. **Growth:** SEO, CRO, content, merchandising, paid media, attribution.
4. **Lifecycle:** customer 360, consent, CRM events, segments, campaigns, retention.
5. **Governance:** policies, prosecutors, evidence ledger, approvals, rollback and audit trail.

## Otonomi merdiveni

- L0 Observe: yalnızca okur ve ölçer.
- L1 Recommend: kanıtlı öneri üretir.
- L2 Draft: kampanya, içerik, kod planı ve workflow taslağı hazırlar.
- L3 Sandbox Execute: izole kopyada kod yazar ve test eder.
- L4 Pull Request: branch, draft PR ve preview hazırlar.
- L5 Limited Autonomy: yalnızca düşük riskli, açıkça allowlist edilmiş işleri otomatik uygular.

Ödeme, fiyat, para iadesi, kullanıcı silme, production migration, gerçek kampanya gönderimi ve customer-data export işlemleri L5'e geçirilmemelidir; insan veya iki aşamalı onay gerektirir.

## İnovasyon katmanları

### Evidence Graph

Her bulgu, kanıt, öneri, kod değişikliği, test, müşteri metriği ve sonuç arasında yönlü bağ kurulur. Sistem “neden bu öneriyi verdi?” sorusuna tek bir agent metniyle değil, doğrulanabilir graf ile cevap verir.

### Skill Marketplace

Skill paketleri sürümlü, imzalı ve izin manifestli olur. Bir skill şunları tanımlar:

- uzmanlık talimatı
- gerekli veri kaynakları
- izin verilen araçlar
- risk sınıfı
- çıktı şeması
- başarı metriği
- doğrulama planı

### Campaign Digital Twin

Kampanya gerçek müşterilere gönderilmeden önce segment, stok, marj, indirim çakışması, frequency cap, consent ve attribution üzerinde simüle edilir.

### Outcome Learning Loop

DevCourt önerinin uygulanmasından sonra sonuç metriğini izler. Başarılı ve başarısız önerileri tenant bağlamında karşılaştırır; fakat model ağırlıklarını müşteri verisiyle izinsiz eğitmez. Öğrenme, policy ve recommendation ranking katmanında gerçekleşir.

### Provider-independent runtime

Ollama, Claude, OpenAI-compatible server veya kurumsal vLLM aynı `advise/fix/status` sözleşmesini uygular. Böylece müşteri veri yerleşimi, maliyet ve kalite tercihine göre sağlayıcı seçer.

## CRM ve müşteri verisi

DevCourt yalnızca repository'den gerçek müşteri davranışı uyduramaz. Customer 360 ekranı için izinli connector gerekir:

- Supabase/Postgres
- e-ticaret order API
- analytics event warehouse
- CRM/Brevo
- support/ticket system

Zorunlu veri ilkeleri:

- tenant izolasyonu
- RLS ve least privilege
- consent ve suppression listeleri
- PII minimizasyonu
- alan bazlı maskeleme
- silme ve export talepleri
- retention policy
- segment sorgusu önizleme
- kampanya öncesi hedef kitle sayısı ve örneklem kontrolü

## Native workflow engine ve n8n

DevCourt'un kendi scheduler, event bus, approval state machine, credential references ve execution history katmanı olmalıdır. n8n yalnızca connector/adaptor olarak kullanılmalıdır. Müşteriye n8n editörünü sunmak veya n8n'i satılan ürünün görünür workflow motoru yapmak ayrı ticari lisans değerlendirmesi gerektirir.

## Ticarileştirme paketleri

- **Starter:** read-only audit, local AI, 1 repository.
- **Professional:** scheduled audits, GitHub PR, preview, SEO/CRM/growth skills.
- **Commerce:** order/stock/campaign/customer connectors and digital twin.
- **Agency:** multiple client workspaces, white-label reports, role separation.
- **Enterprise:** private deployment, SSO, vLLM/Ollama, audit export, custom policy and data residency.

## Ölçülmesi gereken ürün metrikleri

- time to first verified finding
- false-positive acceptance rate
- approved recommendation rate
- fix verification pass rate
- escaped defect rate
- mean time to remediation
- automation success rate
- AI cost per accepted outcome
- customer-reported hours saved
- revenue or retention uplift only when attribution evidence exists
