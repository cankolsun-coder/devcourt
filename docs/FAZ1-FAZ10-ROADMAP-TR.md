# DevCourt 0.8 — FAZ 1 → FAZ 10 Uygulama Planı

Bu sürüm, DevCourt'u yalnızca audit yapan bir panelden **Evidence-First AI Operations OS** mimarisine taşıyan temel ürün katmanlarını birleştirir.

## FAZ 1 — Evidence Foundation
- Branch + commit bağlamı her işin kimliği.
- Kanıt defteri ve doğrulanabilir ledger.
- Case timeline ve karar geçmişi.
- İş, vaka ve düzeltme ID'leri arasında ilişki.

## FAZ 2 — Case Engine
- Vaka yaşam döngüsü: proposed → accepted → in_progress → evidence_required → resolved/dismissed.
- Geçersiz durum geçişleri deterministik olarak engellenir.
- Her vaka için next actions, timeline, AI kullanımı ve bağlı düzeltmeler.

## FAZ 3 — AI Glass Box
- Otomatik provider seçiminin nedeni.
- Model, context planı, batch planı, skill seçimi.
- Tool call ve tool result görünürlüğü.
- Token, süre ve maliyet kaydı.
- Hassas prompt/secret içeriği yerine güvenli özet ve redaksiyon.

## FAZ 4 — Controlled Delivery + Diff
- İzole workspace.
- Dosya bazlı değişiklik listesi.
- Satır bazlı before/after diff.
- Unified patch özeti.
- Test, policy ve court sonucu.
- İnsan onayı olmadan production değişikliği yok.

## FAZ 5 — Rewind + Replay
- Saklanan workspace için rewind.
- Aynı vaka/provider ile kontrollü replay.
- Replay zinciri ve önceki execution referansı.
- Rollback, gerçek ana repository'ye dokunmadan sandbox seviyesinde çalışır.

## FAZ 6 — Cost-Aware Model Router
- Local-first / cost-first / quality-first / balanced stratejileri.
- Provider kapatma ve manuel override.
- Günlük/aylık bütçe kapıları.
- Provider başına token, maliyet, süre ve cost-per-1K token.
- Büyük görevlerde batch planı.

## FAZ 7 — Automation OS
- Schedule + branch + skill + domain + koşul + aksiyon tek otomasyon sözleşmesinde.
- Yeni bulgu, skor düşüşü ve commit değişimi koşulları.
- n8n adapter ile dış workflow entegrasyonu.
- Native scheduler ile ürünün kendi kontrol düzlemi.

## FAZ 8 — Commerce Intelligence
- Ürün/teklif gözlemleri.
- Rakip efektif fiyatı (ürün + kargo).
- Referans fiyat ve tarihsel maksimum karşılaştırması.
- Şişirilmiş referans fiyat ve indirim çerçeveleme anomalileri.
- Pazar pozisyonu ve öneri üretimi.

## FAZ 9 — Cloud Readiness
- Local-first control plane korunur.
- Cloud hedef mimarisi: Workers, Workflows, Durable Objects, R2, Queues, Supabase/Postgres.
- Cloud status ve deployment contract.
- Gerçek cloud provisioning credential gerektirir; local sürüm bunu taklit ederek "hazır" göstermez.

## FAZ 10 — Premium Operations UX
- Realtime SSE.
- UI global kilitlenmez.
- Gerçek çalışan elapsed timer.
- Progress bar ve durum animasyonları.
- Dark / light / system tema.
- Progressive disclosure: basit görünüm, derin detay drawer/modal.
- Glass Box ile kod değişikliği ve AI kararları kullanıcıdan saklanmaz.

## Sonraki üretim kapıları
Bu 10 fazın local beta implementasyonu ile ticari SaaS production aynı şey değildir. Ticari yayın öncesinde tenant izolasyonu, RBAC, secret manager, durable cloud execution, gerçek sandbox izolasyonu, GitHub App permission review, backup/restore, KVKK/GDPR, rate limit, billing ve Playwright/axe/Lighthouse kalite kapıları zorunludur.
