# DevCourt v0.8.0 — Release Notes

## Ana değişiklikler

### 1. Case Engine
Vaka detayları artık yalnızca başlık ve "düzelt" butonu değildir. Vaka; branch, commit, risk, acceptance criteria, affected files, timeline, bağlı job ve AI kullanımına sahip bir operasyon varlığıdır.

### 2. AI Glass Box
AI işinin arka planda "sihirli" görünmesi azaltıldı. Kullanıcı:
- provider ve model,
- routing nedeni,
- context/batch planı,
- seçilen skill'ler,
- tool call izleri,
- token/maliyet,
- dosya değişiklikleri,
- verification sonucu
katmanlarını görebilir.

### 3. Diff Studio
Kontrollü düzeltme sonrası dosya bazlı ve satır bazlı diff tutulur. Büyük diff'ler bounded output ile kesilir; bu, UI'nin devasa dosya çıktısıyla kilitlenmesini önler.

### 4. Rewind + Replay
Saklanan izole workspace, ana repository'ye dokunmadan rewind edilebilir. Aynı vaka, mevcut router/policy üzerinden replay edilebilir.

### 5. Commerce Market Intelligence
Ürün analizi artık sadece "rakip daha ucuz" demek değildir. Efektif fiyat, kargo, referans fiyat, tarihsel maksimum ve önceki gözlem birlikte değerlendirilir. Şişirilmiş referans fiyat ve indirim çerçeveleme anomalileri raporlanır.

### 6. GA4 read-only connector
GA4 Data API için credentialed, read-only connector eklendi. SEO/growth/analytics skill'lerinin ileride gerçek funnel verisiyle çalışmasının temelidir.

### 7. Cloud readiness
Local-first mimari korunurken Cloudflare Workers/Workflows/Durable Objects/R2/Queues + Supabase/Postgres hedef mimarisi tanımlandı. Credential yokken sistem cloud-ready numarası yapmaz.

### 8. UX
- gerçek elapsed timer,
- Glass Box iş özeti,
- teknik event ayrıntıları,
- Diff/Glass Box detay ekranı,
- Rewind/Replay aksiyonları,
- Pazar İstihbaratı ekranı,
- dark/light/system tema tercihi sunucuya da yazılabilir hale getirildi.

## Doğrulama

- 59 Node.js testi geçti.
- Platform API testi geçti.
- Yeni Case Engine, Diff, Market Intelligence ve Rewind testleri eklendi.
- Syntax checks geçti.
- `npm run doctor` çalışıyor; yerel ortamda AI servisleri açık değilse bunu açıkça "bağlantı yok" olarak raporlar.

## Bilinen üretim sınırı

Bu sürüm güçlü bir local beta / control-plane release'idir. Gerçek ticari SaaS için cloud provisioning, tenant izolasyonu, RBAC, secret manager, remote sandbox, GitHub PR yazma, gerçek CRM/e-mail sağlayıcıları, ödeme/billing ve 24/7 durable worker katmanı ayrıca devreye alınmalıdır.
