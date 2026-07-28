# İş Merkezi ve Gözlemlenebilirlik

## Problem

Uzun AI veya audit çalışmaları modal içinde bekletilirse arayüz kullanılamaz hâle gelir ve kullanıcı işlemin nerede olduğunu anlayamaz.

## DevCourt modeli

Her audit, advisory ve fix ayrı bir job’dur:

- queued
- running
- cancelling
- completed
- failed
- cancelled
- interrupted

## Event timeline

Her stage zaman damgası, actor, açıklama, progress ve güvenli metadata taşır.

Audit örnekleri:

- snapshot
- inventory
- skill assessment
- court
- case sync
- evidence

Fix örnekleri:

- routing
- workspace
- skills
- inference
- diff
- policy
- verification
- court

## UI davranışı

- Global ekran kilidi yok
- İş başlatılınca anında job ID
- Sağ üstte aktif job sayısı
- Sağ drawer içinde canlı timeline
- Ekranlar arasında geçiş devam eder
- Düzeltme Stüdyosu aktif ve tamamlanmış işleri gösterir
- SSE ile job güncellemesi

## İptal

İptal sinyali AbortController ile gönderilir. Orchestrator sonraki güvenli stage sınırında durur. Dış model çağrısı kendi transport’u iptali desteklemiyorsa mevcut çağrı tamamlanana kadar bekleme görülebilir; job bu sırada `cancelling` durumunda kalır.

## Restart

DevCourt kapanırken çalışan işler process memory’de kaybolur. Yeniden açılışta queued/running/cancelling işler `interrupted` olarak işaretlenir; hiçbir iş yanlışlıkla completed olmaz.
