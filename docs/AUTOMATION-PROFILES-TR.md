# Profesyonel Otomasyon Profilleri

## Profil yaklaşımı

Bir “genel audit” bütün kontrolleri aynı sıklıkta çalıştırmamalıdır. DevCourt her alanı ayrı profil, skill kapsamı, koşul ve aksiyon olarak yönetir.

## Hazır profiller

- Genel sağlık: haftalık bütünsel kontrol
- Design/UX: design system, responsive, accessibility, CRO
- Technical SEO: indexability, canonical, sitemap, metadata, structured data, internal links
- CRM/lifecycle: consent, event contract, segment, suppression, lifecycle
- Commerce integrity: catalog, stock, cart, checkout, order, shipping, cancellation, return
- Security: secret, auth, unsafe sink, data access, release security
- Performance: asset, render blocking, cache, images, runtime signals
- Test/regression: critical journeys, E2E and regression evidence
- Accessibility: semantics, labels, keyboard and focus
- Growth/campaign: offer, landing page, attribution and readiness
- Analytics: event contract, funnels, attribution, consent and KPI
- Release readiness: tests, security, operations and rollback evidence

## Zamanlama

- Manual
- Once
- Daily
- Weekly with selected weekdays
- Monthly with day-of-month
- Interval in hours
- Start and end date/time
- IANA timezone, default Europe/Istanbul

## Koşullar

- Minimum finding severity
- Only new findings
- Changed files only
- Score drop threshold
- Branch commit change

## Aksiyonlar

- Audit
- Create/update cases
- AI advisory
- n8n notification
- Approval request metadata
- Future controlled-fix proposal policy

## Execution controls

- Timeout
- Retry count
- Concurrent execution guard
- Run history
- Attempt history
- Last error
- Next run

Otomasyonun başarısız olması bulguların başarılı kabul edilmesine neden olmaz. Hata run history’de saklanır.
