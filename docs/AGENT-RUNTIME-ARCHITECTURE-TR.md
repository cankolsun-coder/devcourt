# DevCourt Agent Runtime 0.9 — Mimari Tasarım

## 1. Amaç

DevCourt Agent Runtime, DevCourt'u tek bir "AI düzeltme butonu" olmaktan çıkarıp **kanıt odaklı, branch-aware, multi-agent ve human-governed execution runtime** haline getirir.

Temel yürütme zinciri:

```text
Case Engine
  ↓
Runtime Planner
  ↓
Skill Graph
  ↓
Evidence Agents
  ├─ Browser Agent
  ├─ Analytics Agent
  ├─ Commerce Research Agent
  ├─ CRM Agent
  └─ Marketing Agent
  ↓
AI Router
  ↓
Repository Agent
  ↓
Verification Agent
  ↓
Independent Reviewer
  ↓
Court Agent
  ↓
Human Approval
  ↓
Delivery Agent
  ├─ GitHub PR
  └─ Local Patch / Workspace Artifact
  ↓
Rewind / Replay
```

Bu zincirde model kararları deterministik policy ve evidence katmanını geçersiz kılamaz.

## 2. Neden ayrı bir Runtime?

Audit, Case Engine ve Controlled Fix birbirinden farklı sorumluluklardır:

- **Audit:** Ne yanlış?
- **Case Engine:** Bu sorun nasıl yönetilecek?
- **Agent Runtime:** Bu vakayı hangi ajanlar hangi sırayla, hangi kanıtlarla ve hangi AI sağlayıcısıyla yürütecek?
- **Court:** Sonuç güvenli mi?
- **Delivery:** Onaylanan değişiklik nasıl teslim edilecek?

Runtime bu sınırları tek bir execution ID altında birleştirir.

## 3. Runtime veri modeli

Her execution aşağıdaki kimlikleri taşır:

- execution ID
- project ID
- case ID
- source branch
- target branch
- source commit SHA
- provider preference
- review mode
- runtime phase
- status
- plan
- skill graph
- evidence
- routing decision
- controlled fix proposal
- independent review
- court verdict
- human approval
- delivery result
- checkpoints
- trace

Bu sayede kullanıcı bir değişikliğin sadece sonucunu değil, **neden ve nasıl üretildiğini** inceleyebilir.

## 4. Skill Graph

Skill artık yalnızca statik bir `SKILL.md` dosyası değildir. Runtime, skill'i execution graph'ının bir düğümü olarak ele alır.

Örnek SEO vakası:

```text
Case
 ├─ Technical SEO Skill
 ├─ Analytics Measurement Skill
 ├─ Browser Agent
 ├─ Marketing Agent
 └─ Repository Agent
```

Örnek commerce vakası:

```text
Case
 ├─ Commerce Architect Skill
 ├─ Commerce Research Agent
 ├─ Analytics Agent
 ├─ Marketing Agent
 ├─ Browser Agent
 └─ Repository Agent
```

Graph bağımlılıkları sayesinde evidence ajanları aynı execution grubunda paralel çalışabilir; repository değişikliği ise evidence tamamlandıktan sonra başlar.

## 5. AI Router

Router şu faktörleri birlikte değerlendirir:

- risk
- domain
- task mode
- context ihtiyacı
- provider health
- provider enable/disable politikası
- local/cloud tercihi
- token maliyeti
- günlük/aylık bütçe
- model kalitesi
- context window
- hassas veri politikası

Hedef:

> Her iş için en güçlü modeli kullanmak değil; işi güvenilir biçimde tamamlayabilecek en uygun maliyetli modeli seçmek.

## 6. Tool Registry

Runtime tool'ları merkezi registry üzerinden tanımlar.

Tool risk seviyeleri:

- `read`
- `write`
- `external`
- `irreversible`

Varsayılan davranış:

- read → otomatik
- external → kullanıcı açıkça etkinleştirmediyse bekle
- write → risk/protected path'e göre approval
- irreversible → daima human approval

Bu yapı ileride MCP uyumluluğu için genişletilebilir.

## 7. Evidence-first çalışma

Runtime veri yoksa veri uydurmaz.

Örneğin CRM connector bağlı değilse:

```text
CRM Agent
status: missing
reason: CRM connector yapılandırılmadı
```

Bu durum başarılı veri gibi gösterilmez.

Aynı ilke GA4, Browser ve Commerce Research için geçerlidir.

## 8. Repository Agent

Repository Agent yalnızca izole workspace'te çalışır.

Kurallar:

- source branch değiştirilmez
- ana repository'ye doğrudan yazılmaz
- `.env` ve secret dosyaları okunmaz
- protected path policy uygulanır
- bounded repository tools kullanılır
- değişiklik sonrası gerçek diff hesaplanır
- allowlist verification çalıştırılır
- workspace retained ise rewind mümkündür

## 9. Independent Reviewer

Repository Agent'in kendi raporu kanıt kabul edilmez.

Reviewer bağımsız olarak:

- değişiklik var mı?
- policy ihlali var mı?
- test başarısız mı?
- kabul kriterleri karşılanmış mı?
- risk ile değişiklik kapsamı uyumlu mu?

sorularını değerlendirir.

İki mod vardır:

- Deterministic Review: ek AI maliyeti yok.
- AI Review: ikinci AI çağrısı ile bağımsız eleştiri.

Deterministic evidence her zaman model yorumundan üstündür.

## 10. Court

Court kararı şu girdileri birleştirir:

- change request
- policy
- verification
- diff review
- rollback plan
- prosecutor reviews
- runtime evidence

Sonuçlar:

- approved
- changes_required
- rejected
- escalate_to_human

Yüksek ve kritik riskler için human approval kapısı korunur.

## 11. Human Approval

Approval UI yalnızca "Onayla" butonu değildir.

Kullanıcı şunları görmelidir:

- vaka
- branch
- commit
- provider
- model
- skill graph
- evidence
- AI tool trace
- diff
- test sonuçları
- reviewer sonucu
- Court kararı
- risk
- rollback durumu

Onay verilmeden GitHub PR teslimatı yapılmaz.

## 12. Delivery

GitHub projesinde delivery:

1. hedef branch SHA alınır
2. Agent branch oluşturulur
3. değişen dosyalar Git tree'e yazılır
4. commit oluşturulur
5. branch oluşturulur
6. Pull Request açılır

Automatic merge yoktur.

Local projede delivery şu aşamada patch/workspace artifact olarak kalır.

## 13. Rewind ve Replay

Rewind:

- retained workspace içindeki değişiklikleri baseline'a döndürür
- ana repository'yi değiştirmez

Replay:

- aynı case'i yeni execution ID ile tekrar çalıştırır
- önceki execution referansını korur
- provider veya review mode değiştirilebilir

Bu yapı ileride checkpoint bazlı branching/time-travel özelliğine genişletilebilir.

## 14. Realtime UX

Runtime UI aşağıdaki durumları canlı göstermelidir:

- current phase
- elapsed time
- provider
- model
- active agent
- current tool
- evidence status
- batch progress
- reviewer status
- Court status
- human approval request

Kullanıcı ekranı kilitlenmez. Job Center ve Execution Glass Box ayrı çalışır.

## 15. Güvenlik sınırı

v0.9 local beta'da:

- production mutation yok
- automatic merge yok
- secret prompt yok
- external tools opt-in
- protected path approval
- high/critical human approval
- GitHub PR explicit delivery

Cloud production'a geçmeden önce:

- tenant isolation
- RBAC
- secret manager
- ephemeral remote sandbox
- audit log retention
- rate limiting
- billing controls
- webhook replay protection
- signed artifacts
- backup/restore

zorunludur.
