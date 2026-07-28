# DevCourt GitHub App Kurulum Spesifikasyonu

## Read-only Audit yetki profili

- Contents: Read-only
- Metadata: Read-only
- Webhook events: installation, installation_repositories

Bu profil repository snapshot'ı ve branch doğrulaması için yeterlidir. Pull request, checks, issues ve contents write izinleri verilmez.

## Gelecek Draft Fix profili

Draft Fix fazında ayrı ve açık kullanıcı onayıyla aşağıdaki ek izinler değerlendirilecektir:

- Contents: Read and write
- Pull requests: Read and write
- Checks: Read and write

Bu profil read-only audit profilinden ayrı tutulmalıdır. Production deploy, secrets ve administration izinleri istenmemelidir.

## Kimlik doğrulama zinciri

1. DevCourt App ID ve PEM private key ile en fazla 9 dakikalık RS256 JWT üretir.
2. JWT ile belirli installation ID için installation access token ister.
3. Installation token yaklaşık bir saat geçerlidir.
4. Token yalnızca App'in repository seçimi ve izinleri kapsamında çalışır.
5. Token süresi bittiğinde yeni token üretilir; uzunluk veya eski token formatı varsayılmaz.

## Webhook güvenliği

`/api/github/webhooks` endpoint'i ham request body üzerinde `X-Hub-Signature-256` HMAC doğrulaması yapar. İmzasız veya hatalı payload 401 ile reddedilir.

## Setup URL güvenliği

GitHub'ın `installation_id` query parametresine doğrudan güvenilmez. DevCourt, ID'yi GitHub App JWT ile `/app/installations/{id}` üzerinden doğruladıktan sonra repository listeler.
