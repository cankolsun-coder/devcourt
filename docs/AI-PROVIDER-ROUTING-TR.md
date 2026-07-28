# AI Provider Routing

## Amaç

DevCourt’un tek modele kilitlenmeden her vakayı uygun sağlayıcıya yönlendirmesi.

## Yerleşik sağlayıcılar

| Provider | Yerel | Token zorunlu | Advisory | Fix | Varsayılan |
|---|---:|---:|---:|---:|---|
| Ollama | Evet | Hayır | Evet | Evet | Açık |
| LM Studio | Evet | Hayır | Evet | Evet | Açık |
| Jan | Evet | Genellikle hayır | Evet | Evet | Açık |
| llama.cpp | Evet | Hayır | Evet | Evet | Açık |
| LocalAI | Evet | Yapılandırmaya bağlı | Evet | Evet | Açık |
| Claude Code CLI | Hayır | Hesap/API | Evet | Evet | Kapalı |
| Claude Agent SDK | Hayır | Evet/cloud auth | Evet | Evet | Kapalı |

## Karar sırası

1. Provider kullanıcı tarafından açık mı?
2. Endpoint veya auth hazır mı?
3. İstenen çalışma türüne izin veriliyor mu?
4. Vaka riski provider limitini aşıyor mu?
5. Tahmini context provider limitini aşıyor mu?
6. Hassas görev cloud’a çıkabilir mi?
7. Günlük veya aylık bütçe dolmuş mu?
8. Kalite, locality, latency, tool calling ve context puanı nedir?

## Claude kullanım görünürlüğü

Provider health discovery inference değildir. DevCourt yalnızca aşağıdaki aksiyonları usage kaydı olarak işler:

- explicit model test
- advisory
- controlled fix
- AI aksiyonlu automation

Kayıt alanları:

- Provider ve model
- Proje, branch, case ve job
- Başlama/bitiş
- Süre
- Prompt/output/total tokens — sağlayıcı döndürürse
- Cost USD — sağlayıcı döndürürse
- Routing gerekçesi
- Fallback zinciri

Plan hesabının kalan global kotası provider tarafından API ile verilmediğinde DevCourt bunu tahmin etmez.

## Operasyon politikası

Önerilen production varsayılanı:

- `balanced`
- local providers açık
- cloud providers kapalı
- cloud fallback kapalı
- sensitive code local
- max concurrent AI jobs: 1
- provider günlük/aylık bütçe
- critical risk için zorunlu insan onayı
