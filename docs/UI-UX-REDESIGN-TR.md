# DevCourt React Control Plane Tasarım Spesifikasyonu

## Hedef

Yoğun uzmanlık verisini sade bir karar akışına dönüştürmek. İlk bakışta kullanıcı yalnızca üç şeyi görmelidir:

1. Şu anda sistem sağlıklı mı?
2. En önemli sonraki aksiyon nedir?
3. DevCourt bunu kendi başına hangi seviyeye kadar yapabilir?

## Ana navigasyon

Sol menü son SaaS sürümünde yedi ana başlığa indirilmelidir:

- Home
- Projects
- Work
- Automations
- Skills
- Insights
- Settings

Audit, Cases, Opportunities, Fixes, Court ve Evidence ekranları proje içindeki sekmeler veya detay drawer'ları olmalıdır. Bu yapı 14 eşit menü öğesinin yarattığı bilişsel yükü azaltır.

## React teknoloji seti

- React + TypeScript + Vite
- TanStack Query: API cache, deduplication, background refresh and mutation state
- Radix Primitives: dialog, popover, tabs, menu, tooltip and accessible focus behavior
- Motion for React: enter/exit and layout transitions
- SSE/WebSocket: agent log streaming
- Virtualized lists: findings, evidence and executions

## Performans hedefleri

- Click feedback: 100 ms altında
- Cache'den ekran değişimi: 200 ms altında
- Loading skeleton: ilk frame'de
- Uzun agent işi: anında job ID ve streaming progress
- Büyük tablolar: pagination veya virtualization
- State endpoint yerine alan bazlı query endpoints
- Audit sırasında tüm dashboard'u kilitlemek yerine yalnızca ilgili işlemi disable et

## Animasyon sistemi

Animasyon dekorasyon için değil, durum değişimini açıklamak için kullanılmalıdır:

- view enter: 140–180 ms opacity + 4 px translate
- drawer/modal: 160–220 ms
- progress state: layout animation
- success/failure: tek kısa state transition
- charts: yalnızca ilk görünüm ve veri değişiminde
- `prefers-reduced-motion` ile tamamen azaltılabilir
- glow, sürekli parlayan kart ve uzun loading animasyonları kullanılmaz

## Ana ekran

- Project health
- Next Best Action
- Autonomy Level
- Active job
- P0/P1 count
- Recent verified outcome
- AI provider and data residency badge

Detaylar progressive disclosure ile açılır. Her kartın tek bir ana aksiyonu olur.

## Düzeltme akışı

Case → Scope → Provider → Plan → Sandbox Run → Diff → Tests → Court → Approval → PR

Her adım tek stepper içinde görünür. Kullanıcı aynı anda bütün log, diff ve policy ayrıntısını görmez; “Details” drawer açar.

## Tasarım dili

- koyu nötr zemin, tek vurgu rengi
- durum renkleri yalnızca semantik: success, warning, danger
- 8 px spacing grid
- sınırlı radius ailesi
- yüksek kontrastlı metin
- tablo yerine karar kartı; tablo yalnızca veri kıyaslamasında
- bütün icon-only butonlarda accessible label ve tooltip
- klavye ile tüm kritik akışlar

## Kalite kapıları

- component Storybook states
- keyboard and screen-reader checks
- Playwright critical journeys
- screenshot visual regression
- responsive viewports
- reduced-motion snapshot
- Lighthouse and axe checks
