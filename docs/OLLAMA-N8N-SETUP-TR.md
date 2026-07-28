# Ollama ve n8n Kurulumu

## Ollama

DevCourt yerel Ollama API'sini varsayılan olarak `http://127.0.0.1:11434` adresinde arar. Yerel API için API token gerekmez.

### Model seçimi

- 8–16 GB birleşik bellek: küçük modelle yalnızca danışmanlık, sınıflandırma ve küçük dosya düzeltmeleri.
- 16–24 GB: `qwen3:8b` iyi bir başlangıç; yüksek riskli kod kararları bağımsız doğrulamadan geçmelidir.
- 32 GB ve üzeri: `qwen3-coder:30b` daha güçlü repository ve agentic coding kalitesi sağlayabilir; model dosyası yaklaşık 19 GB olsa da çalışma bağlamı ayrıca bellek kullanır.
- Büyük bağlam değerini cihaz belleğine göre ayarla. Varsayılan DevCourt bağlamı 32768'dir; modelin teorik maksimumunu otomatik kullanmak yerel makinede iyi bir fikir değildir.

```bash
ollama pull qwen3:8b
ollama list
curl http://127.0.0.1:11434/api/version
```

DevCourt:

```bash
export DEVCOURT_OLLAMA_MODEL="qwen3:8b"
export DEVCOURT_OLLAMA_CONTEXT_SIZE="32768"
export DEVCOURT_OLLAMA_MAX_TOOL_TURNS="18"
export DEVCOURT_AI_ROUTING="local_first"
npm run platform
```

Panelde **Entegrasyonlar → Ollama Local AI → Modeli Test Et**.

## n8n

DevCourt'un n8n bağlantısı tek yönlü, imzalı bir event adapter'ıdır. n8n DevCourt'un karar motoru, credential kasası veya ana workflow runtime'ı değildir.

n8n içinde bir Webhook node oluştur ve POST kabul et. Ardından:

```bash
export DEVCOURT_N8N_WEBHOOK_URL="https://n8n.example/webhook/devcourt"
export DEVCOURT_N8N_WEBHOOK_SECRET="uzun-rastgele-secret"
npm run platform
```

Gönderilen başlıklar:

- `x-devcourt-event`
- `x-devcourt-delivery`
- `x-devcourt-timestamp`
- `x-devcourt-signature-256`

İmza gövdesi:

```text
sha256=HMAC_SHA256(secret, timestamp + "." + rawBody)
```

Payload içinde `token`, `secret`, `password`, `apiKey`, `authorization`, `cookie` ve private-key alanları gönderimden önce maskelenir.

### Önerilen n8n iş akışları

- Yeni P0/P1 → Slack veya e-posta uyarısı
- Haftalık audit → yönetici özeti
- Onaylanan CRM fırsatı → Brevo taslak akışına gönderim
- Kampanya önerisi → insan onayı bekleyen görev
- Fix proposal → Jira/Linear/GitHub issue oluşturma
- Release kararı BLOCKED → deploy workflow'unu durdurma

Gerçek müşteri credential'larını DevCourt'a veya ortak n8n instance'ına düz metin olarak koyma. Her tenant için ayrı secret referansı, erişim politikası ve audit kaydı kullan.
