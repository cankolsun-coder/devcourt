# DevCourt ürün araştırması ve farklılaşma kararı

## Rakip kategorilerinden alınan dersler

### Workflow orkestrasyonu

Olgun orkestrasyon araçları zamanlama, event trigger, retry, timeout, backfill, koşullar, paralellik, artifact ve execution history gibi özellikleri birlikte ele alır. DevCourt otomasyonlarının yalnızca bir cron formu olmaması; vaka, branch, skill, AI politikası, kanıt ve sonuç eylemlerini tek yürütme sözleşmesinde toplaması bu nedenle zorunludur.

### Developer automation

Developer-first ürünler script, workflow, webhook, background job ve UI katmanlarını birbirine bağlar. DevCourt'un farkı genel amaçlı script koşmaktan ziyade kod değişikliklerini commerce/product bağlamı, kalite kapıları ve kanıt zinciriyle yönetmesidir.

### AI agent ürünleri

Kod agent'larında en kritik sınır model kalitesi kadar sandbox, araç izinleri, branch izolasyonu, context yönetimi, maliyet kontrolü ve doğrulamadır. DevCourt'ta provider seçimi tek başına karar değildir; Context Planner, Policy Engine, Evidence Verifier ve Court birlikte karar verir.

## Kullanıcı şikâyetlerinden çıkan ürün gereksinimleri

Automation topluluklarında tekrarlanan operasyon problemleri şunlardır:

- sessiz başarısızlık,
- karmaşık akışlarda debug zorluğu,
- hangi adımda ve hangi veriyle hata olduğunun görünmemesi,
- retry/backoff ve fallback'in sonradan eklenmesi,
- credential süresi dolunca akışın durması,
- maliyetin ve token tüketiminin görünmemesi,
- bir workflow büyüyünce bakım sahibinin belirsizleşmesi,
- başarılı demo ile güvenilir production çalışması arasındaki fark.

DevCourt v0.7 bu nedenle Job Center, event timeline, remediation, provider reasoning, retry, timeout, branch fingerprint, Evidence Ledger ve bütçe kapılarını ürünün merkezine koyar.

## DevCourt'un farklılaştırıcı çekirdeği

### Evidence Graph

`bulgu → dosya → branch/commit → skill → fırsat/vaka → AI planı → diff → test → savcı → hakim → sonuç`

Bu zincir, “AI bir şey yazdı” yerine kararın nedenini ve sonucu denetlenebilir hale getirir.

### Court Governance

LLM görüşü deterministik kapıları geçersiz kılamaz. Başarısız kritik test, secret sızıntısı, korunan migration veya açık P0/P1 otomatik olarak release'i engeller.

### Context-Aware Multi-Provider Routing

Görev risk, gizlilik, context, araç ihtiyacı, kalite, hız ve bütçeyle profillenir. Büyük iş tek prompt'a zorlanmaz; batch planına bölünür. Kullanıcı ister otomatik yönlendirme ister manuel override kullanır.

### Branch Intelligence

Her audit, vaka ve düzeltme source branch ve commit'e bağlıdır. Farklı feature branch'ler birbirinin bulgularını kapatamaz.

### Commerce/Product Specialization

DevCourt yalnızca kod hatası aramaz. Checkout, stok, sipariş, iade, CRM consent, lifecycle, SEO, merchandising, CRO, analytics ve kampanya hazırlığını aynı ürün modeli içinde değerlendirir.

### Autonomy Ladder

- L0: Gözlemle
- L1: Öner
- L2: Plan/taslak hazırla
- L3: Sandbox'ta uygula
- L4: Draft PR hazırla
- L5: Yalnızca açıkça izinli düşük riskli değişiklikleri otomatikleştir

Ürün müşteriye “tam otonomi” satmak yerine ölçülebilir ve geri alınabilir yetki seviyeleri sunmalıdır.

## Sonraki inovasyonlar

1. Execution Replay: aynı input/provider/model/policy ile kontrollü yeniden oynatma.
2. Outcome Loop: öneri uygulandıktan sonra SEO, conversion, error rate veya CRM sonucu gerçekten değişti mi?
3. Campaign Digital Twin: segment, consent, stok, marj, landing page, kupon ve measurement'ı gönderimden önce simüle etme.
4. Customer 360 + Segment Studio: izinli müşteri ve sipariş verisi üzerinden açıklanabilir segmentler.
5. Skill Marketplace: sektör ve entegrasyon bazlı imzalı skill paketleri.
6. Policy Simulator: politika değişikliğinin hangi mevcut vaka ve otomasyonları etkileyeceğini önceden gösterme.
7. Provider Benchmark Lab: aynı vaka üzerinde anonimleştirilmiş kalite, süre ve maliyet karşılaştırması.

## v0.8 dış araştırma sentezi

DevCourt'un farklılaşması yalnızca "bir LLM'e prompt gönderme" olmamalıdır. Güncel açık kaynak ekosisteminden alınan ana dersler:

- Cline: headless CLI/CI, SDK, paralel worktree ve insan onaylı araç kullanımı güçlü bir agent execution modelidir.
- OpenHands: agent SDK + local/self-hosted çalışma + cloud ölçekleme ayrımı önemlidir.
- Windmill: script → workflow → UI → Git sync zinciri, otomasyonun sadece canvas olmadığını gösterir.
- Kestra: event-driven + scheduled orchestration, retry, timeout, branching, artifact ve Git versioning birinci sınıf olmalıdır.
- Temporal: durable execution ve otomatik retry, uzun süren işlerin güvenilirliği için referans mimaridir.
- LiteLLM: provider abstraction, routing, fallback, budget ve spend tracking tek gateway katmanında toplanabilir.
- Langfuse: LLM trace, eval, prompt ve maliyet gözlemlenebilirliği Glass Box için doğal referanstır.

DevCourt'un önerilen farklılaştırması: **Case Engine + AI Glass Box + Evidence Ledger + Diff Studio + Rewind/Replay + Cost-Aware Router + Commerce Intelligence** birleşimidir. Bu kombinasyonun amacı n8n, Cline veya OpenHands'i kopyalamak değil; şirketin gerçek operasyon kararlarını kanıt, politika ve insan onayıyla yönetmektir.
