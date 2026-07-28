# AI Runtime

## İki katman

DevCourt iki farklı zeka katmanı kullanır:

1. **Deterministik çekirdek:** AI olmadan audit, backlog, opportunity, policy, savcı, hakim, ledger ve schedule çalışır.
2. **Model sağlayıcısı:** Claude Code CLI veya Claude Agent SDK; advisory ve kontrollü fix üretir.

## Claude Code CLI

Yerel cihazda Claude Code kurulu ve authenticated ise DevCourt bunu algılar. Non-interactive print mode, JSON schema, turn/budget sınırı, araç allowlist’i ve session persistence kapatma kullanılır.

## Claude Agent SDK

Sunucu/SaaS sürümü için opsiyonel adaptördür. API key veya desteklenen cloud provider kimliği gerekir. DevCourt sağlayıcı abstraction’ı sayesinde gelecekte başka model sağlayıcıları eklenebilir.

## Kontrollü fix sınırı

Agent source repository’de çalışmaz. DevCourt ayrı workspace kopyalar; ağ ve shell kapalıdır. Değişiklik bitince DevCourt kendi diff ve test motorunu çalıştırır. Sonuç hiçbir zaman otomatik merge edilmez.
