# DevCourt v0.9.1 — Agent Runtime + Native Connectors

## Amaç

v0.9.1, DevCourt Agent Runtime'ı gerçek operasyon akışına yaklaştırır. Özellikle iki problem çözülür:

1. AI'nin yaptığı değişiklikler ve saklanan dosyalar tam olarak görülebilir.
2. Dış veri kaynakları native connector olarak Agent Runtime'a bağlanabilir.

## Execution lifecycle

```text
Case Engine
→ immutable branch/commit snapshot
→ Skill Graph
→ Evidence Agents
→ AI Router
→ isolated workspace
→ Repository Agent
→ Diff + before/after artifacts
→ Verification
→ Independent Reviewer
→ Court
→ Human Approval
→ GitHub tree
→ Commit
→ refs/heads update (push)
→ Pull Request
→ Rewind / Replay
```

## Kod değişikliği nerede tutulur?

- Kaynak repository: hiçbir audit/fix işlemi için checkout branch'i otomatik değiştirilmez.
- Agent workspace: `proposal.workspace.rootPath` altında retained isolated workspace.
- Artifact Store: `<platformHome>/artifacts/executions/<executionId>/`.
- Manifest: `manifest.json`.
- Patch: `diff.patch`.
- Dosyalar: `files/<relative-path>/before.txt` ve `after.txt`.
- Execution snapshot: `execution.json`.

## GitHub delivery

DevCourt local checkout üzerinde `git checkout` yaparak kullanıcının çalışma ağacını değiştirmez. GitHub delivery aşamasında GitHub Git Database API kullanılır:

1. Base branch ref çözülür.
2. Agent branch çakışması kontrol edilir.
3. Base tree alınır.
4. Değişen dosyalarla yeni tree oluşturulur.
5. Commit oluşturulur.
6. `refs/heads/<agent-branch>` güncellenir; bu push eşdeğeridir.
7. Pull Request açılır.

Her adım `delivery.steps` içinde saklanır ve Agent Runtime Glass Box'ta görüntülenir.

Automatic merge varsayılan olarak kapalıdır.

## Native connectors

- Brevo
- Shopify Admin GraphQL
- Google Search Console
- Google Ads REST / GAQL
- Meta Ads Graph API
- iyzico HMACSHA256 / IYZWSv2
- Supabase Data REST API
- Playwright Browser Agent

Tüm connectorlar read-only varsayılanıyla gelir. Yazma/geri döndürülemez operasyonlar ayrı policy ve human approval gerektirmelidir.

## Browser Agent

Playwright paketini ve Chromium'u kur:

```bash
npm install
npx playwright install chromium
```

Sonra allowlist tanımla:

```bash
export DEVCOURT_BROWSER_ALLOWED_HOSTS=cosmoskin.com.tr
```

Browser Agent yalnızca allowlist içindeki HTTP(S) hostlarda çalışır. Screenshot ve Playwright trace artifact olarak saklanabilir.

## Doğrulama

```bash
npm test
npm run doctor
npm run agent-runtime:doctor
npm run browser:doctor
```

`npm run browser:doctor` Playwright ve Chromium kurulumu yapıldıktan sonra PASS vermelidir.
