# DevCourt SkillOS

## Amaç

SkillOS, uzmanlık bilgisini model prompt’una gömülü ve değiştirilemez bir metin olmaktan çıkarır. Her uzmanlık; sürümlenebilir, test edilebilir, proje bazında etkinleştirilebilir ve Claude Code ile paylaşılabilir bir paket olur.

## Kaynaklar ve öncelik

1. `<project>/.devcourt/skills/<id>`
2. `<project>/.claude/skills/<id>`
3. `<DEVCOURT_HOME>/skills/<id>`
4. `<devcourt>/skills/builtin/<id>`

Aynı ID birden fazla kaynakta bulunursa üst sıradaki paket geçerlidir.

## Paket sözleşmesi

`SKILL.md` Claude uyumlu instruction dosyasıdır. `devcourt.json` ise DevCourt’un risk, domain, mode, tool ve çıktı metadata’sını taşır.

Skill modları:

- `audit`: deterministik bulguyu yorumlar ve ölçer.
- `advisory`: stratejik öneri üretir.
- `fix`: kontrollü Builder’a uygulama kuralları verir.

## Güvenlik

Yerel yüklemede yalnızca `.md`, `.json`, `.txt`, `.yaml`, `.yml` dosyaları kabul edilir. Symlink, binary, büyük dosya ve 2 MB üzeri paket engellenir. Skill paketi executable kod değildir; agent yetkisini genişletemez.
