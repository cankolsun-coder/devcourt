# DevCourt Branch Workspaces

DevCourt'ta branch bir arayüz filtresi değil, çalışma alanının kimliğidir. Her audit, vaka, AI danışmanlık çalışması, kontrollü düzeltme ve otomasyon belirli bir kaynak branch ile ilişkilendirilir.

## Temel kavramlar

- **Kaynak branch:** Denetlenen ve düzeltmenin başlangıç noktası olan branch.
- **Kaynak commit:** Audit başladığında çözümlenen immutable commit SHA.
- **PR hedef branch'i:** Düzeltme tamamlandığında draft pull request'in yöneltileceği branch.
- **Agent branch'i:** `devcourt/<case-slug>` formatında kaynak branch'ten türetilen ayrı branch.
- **Snapshot modu:** `working_tree` veya `committed_ref`.

## Güvenli çalışma akışı

```text
Repository
  → Kaynak branch seç
  → Commit SHA çözümle
  → Salt okunur snapshot oluştur
  → Audit + skill değerlendirmesi
  → Branch'e özel P0–P3 vakalar
  → İzole AI workspace
  → Diff + test + policy gate
  → devcourt/... agent branch önerisi
  → Draft PR
  → İnsan onayı
```

## Yerel repository davranışı

### Working tree

Aktif checkout doğrudan okunur. Commit edilmemiş değişiklikler audit'e dahil olabilir. Bu mod hızlı geliştirme kontrolü içindir.

### Committed branch snapshot

DevCourt `git archive` kullanarak seçilen ref'i geçici klasöre çıkarır. Kullanıcının branch'i değiştirilmez, index'e veya working tree'ye yazılmaz. Audit sonunda snapshot silinir.

## GitHub davranışı

GitHub bağlantısı branch listesini ve koruma bilgisini okur. Seçilen branch doğrulanır, commit SHA kaydedilir ve repository içeriği geçici snapshot olarak materialize edilir. Fine-grained token yalnızca bellek içinde tutulur; ticari sürümde GitHub App installation token kullanılır.

## Branch izolasyonu

Aynı bulgu farklı branch'lerde ayrı vaka olarak saklanır:

```text
TASK-SEO-001@main
TASK-SEO-001@seo-landing-pages
TASK-SEO-001@design-homepage-v2
```

Bu sayede bir branch'teki çözüm başka branch'teki vakayı yanlışlıkla kapatmaz.

## Otomasyonlar

Bir otomasyon oluşturulduğunda seçili branch otomasyon kaydına sabitlenir. Kullanıcı daha sonra proje ekranında başka branch seçse bile zamanlanmış audit kendi branch'i üzerinde devam eder.

## Kontrollü düzeltme

Bir vaka hangi branch'te oluştuysa düzeltme de o branch üzerinde hazırlanmalıdır. Kullanıcı farklı branch seçmişse DevCourt çalışmayı engeller ve doğru branch'in seçilmesini ister. Düzeltme önerisi şu alanları taşır:

- `sourceBranch`
- `sourceCommitSha`
- `baseBranch`
- `proposedAgentBranch`
- değişen dosyalar
- doğrulama komutları
- policy ve test sonucu

## Henüz kapalı olan yayınlama adımı

v0.5.2 agent branch adını ve PR hedefini üretir fakat GitHub'a branch push etmez veya PR açmaz. Bu işlem sonraki kontrollü yayın katmanında GitHub App üzerinden, insan onayı ve required checks ile açılacaktır.
