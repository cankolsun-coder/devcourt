# Agent Runtime Araştırma Notları — 2026

Bu doküman DevCourt Agent Runtime tasarımında kullanılan dış mimari referansları özetler.

## MCP

MCP, model uygulamaları ile dış kaynak ve araçlar arasında standart bir ayrım sağlar:

- prompts
- resources
- tools

DevCourt Tool Registry bu ayrımı kendi güvenlik katmanıyla uygulamaya başladı. İleride MCP server/client desteği eklenebilir.

## Anthropic Tool Use

Tool-calling modelin doğrudan işletim sistemi üzerinde kontrolsüz çalışması anlamına gelmez. Model yapılandırılmış tool çağrısı üretir; uygulama bu çağrıyı çalıştırır ve sonucu modele geri verir.

DevCourt'un bounded repository tools yaklaşımı bu nedenle korunur.

## Human-in-the-loop

Yüksek riskli veya geri döndürülemez işlemler execution'ı durdurup insan kararı beklemelidir.

DevCourt'ta bu model:

```text
Agent Proposal
↓
Court
↓
Human Approval
↓
Delivery
```

şeklindedir.

## Durable Execution

Uzun süren agent workflow'larında state'in checkpoint'lenmesi, crash sonrası kaldığı yerden devam etmesi ve approval sonrası resume edilebilmesi önemlidir.

DevCourt v0.9 local JSON checkpoint temelini kurar. v0.10'da durable cloud workflow'a taşınacaktır.

## Checkpoint / Rewind

AI coding araçlarında shadow repository/checkpoint yaklaşımı kullanıcıya hızlı rollback imkânı verir.

DevCourt bunu workspace seviyesinde daha kontrollü uygular:

- source repository immutable
- isolated workspace mutable
- diff retained
- rewind workspace
- replay case

## GitHub Delivery

GitHub PR'lar status checks ve branch protection ile birlikte kullanıldığında AI değişiklikleri merge öncesi kalite kapılarından geçirilebilir.

DevCourt'un hedefi:

```text
DevCourt Court
+
GitHub PR
+
GitHub Checks
+
Human Review
```

kombinasyonudur.

## Tasarım kararı

DevCourt, Cline/OpenHands/n8n/Temporal/LangGraph gibi sistemlerin tek bir kopyası olmayacaktır.

Farklılaşma noktası:

```text
Evidence
+
Case Engine
+
Skill Graph
+
Cost-Aware AI Router
+
Multi-Agent Runtime
+
Independent Review
+
Court
+
Business Intelligence
```

Bu katmanların aynı execution ID altında ilişkilendirilmesi DevCourt'un ana ürün avantajıdır.
