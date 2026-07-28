# Native Connector Kurulumu

DevCourt connector secretlarını kaynak koduna yazmaz. Environment variable veya production secret manager kullanın.

## Brevo

```bash
export DEVCOURT_BREVO_API_KEY=...
```

Kullanım: contacts, lists, campaigns, campaign reports, transactional events.

## Shopify

```bash
export DEVCOURT_SHOPIFY_SHOP=your-shop
export DEVCOURT_SHOPIFY_ACCESS_TOKEN=shpat_...
export DEVCOURT_SHOPIFY_API_VERSION=2026-07
```

Kullanım: products, orders, inventory. Admin GraphQL API kullanılır.

## Search Console

```bash
export DEVCOURT_GSC_SITE_URL=https://cosmoskin.com.tr/
export DEVCOURT_GSC_ACCESS_TOKEN=...
```

Alternatif olarak OAuth refresh token ile token yenileme kullanılabilir.

## Google Ads

```bash
export DEVCOURT_GOOGLE_ADS_DEVELOPER_TOKEN=...
export DEVCOURT_GOOGLE_ADS_CUSTOMER_ID=1234567890
export DEVCOURT_GOOGLE_ADS_LOGIN_CUSTOMER_ID=1234567890
export DEVCOURT_GOOGLE_ADS_CLIENT_ID=...
export DEVCOURT_GOOGLE_ADS_CLIENT_SECRET=...
export DEVCOURT_GOOGLE_ADS_REFRESH_TOKEN=...
```

Google Ads API için developer token ve OAuth credentials gereklidir. Manager hesabı üzerinden erişimde login customer ID kullanılır.

## Meta Ads

```bash
export DEVCOURT_META_ACCESS_TOKEN=...
export DEVCOURT_META_AD_ACCOUNT_ID=act_123456789
export DEVCOURT_META_API_VERSION=v25.0
```

## iyzico

```bash
export DEVCOURT_IYZICO_API_KEY=...
export DEVCOURT_IYZICO_SECRET_KEY=...
export DEVCOURT_IYZICO_BASE_URL=https://api.iyzipay.com
```

İmzalama IYZWSv2 HMACSHA256 akışını kullanır. Payment reporting read-only analiz için kullanılabilir.

## Supabase

```bash
export DEVCOURT_SUPABASE_URL=https://<project-ref>.supabase.co
export DEVCOURT_SUPABASE_SERVICE_ROLE_KEY=...
export DEVCOURT_SUPABASE_SCHEMA=public
```

Service role key yalnızca DevCourt backend tarafında tutulmalıdır; tarayıcıya gönderilmemelidir.

## Browser Agent

```bash
export DEVCOURT_BROWSER_ALLOWED_HOSTS=cosmoskin.com.tr,staging.cosmoskin.com.tr
npm run browser:install
npm run browser:doctor
```

Browser Agent'ın gerçek web aksiyonları allowlist dışında çalışmaz.
