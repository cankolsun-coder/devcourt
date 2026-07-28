import { round } from './contracts.mjs';

/**
 * Connector çıktısı → Business Twin metrik noktası.
 *
 * Her adapter, ilgili connector'ın GERÇEK yanıt şeklini okur:
 *   GA4 ............. Data API v1beta runReport
 *   Shopify ......... Admin GraphQL `orders`/`products` node listeleri
 *   Search Console .. webmasters/v3 searchAnalytics.query
 *   Meta Ads ........ Graph API insights
 *   Google Ads ...... GAQL searchStream sonuç blokları
 *
 * Adapter'lar yorum yapmaz, birim çevirir ve dönemler. Yön ve anlam
 * Root Cause Engine'in işidir.
 */

/**
 * GA4 runReport yanıtını metrik noktalarına çevirir.
 * Ürün bazlı analiz için `itemId`/`itemName` boyutu; ürün yoksa site geneli.
 */
export function ga4ReportToMetrics(report = {}, { period, subjectType = 'product', subjectDimension = 'itemId', metricNames = null } = {}) {
  const dimensionNames = (report.dimensionHeaders ?? []).map((item) => item.name);
  const metricHeaders = (report.metricHeaders ?? []).map((item) => item.name);
  const subjectIndex = dimensionNames.indexOf(subjectDimension);
  const points = [];

  for (const row of report.rows ?? []) {
    const dimensionValues = (row.dimensionValues ?? []).map((item) => item.value);
    const subjectId = subjectIndex >= 0 ? dimensionValues[subjectIndex] : 'site';
    if (!subjectId) continue;
    const dimensions = Object.fromEntries(
      dimensionNames.map((name, index) => [name, dimensionValues[index]]).filter(([name]) => name !== subjectDimension)
    );
    (row.metricValues ?? []).forEach((cell, index) => {
      const name = metricHeaders[index];
      if (!name || (metricNames && !metricNames.includes(name))) return;
      const value = Number(cell.value);
      if (!Number.isFinite(value)) return;
      points.push({
        subjectType: subjectIndex >= 0 ? subjectType : 'channel',
        subjectId,
        metric: GA4_METRIC_NAMES[name] ?? name,
        value,
        sampleSize: name === 'sessions' || name === 'itemViews' ? value : null,
        period,
        dimensions,
        source: 'ga4'
      });
    });
  }
  return points;
}

/** GA4 API adları → DevCourt kanonik metrik adları (hypothesis.mjs kategori tablosuyla eşleşir). */
const GA4_METRIC_NAMES = Object.freeze({
  sessions: 'sessions',
  totalUsers: 'new_users',
  newUsers: 'new_users',
  itemViews: 'product_views',
  itemsViewed: 'product_views',
  addToCarts: 'add_to_cart_rate',
  bounceRate: 'bounce_rate',
  purchaseRevenue: 'revenue',
  itemRevenue: 'revenue',
  itemsPurchased: 'units_sold',
  transactions: 'orders',
  ecommercePurchases: 'orders'
});

/**
 * Shopify Admin GraphQL sipariş listesini ürün bazlı satış metriklerine indirger.
 * Sipariş satırları SKU üzerinden ürüne bağlanır; SKU yoksa başlık kullanılır.
 * İptal/iade edilmiş siparişler `displayFinancialStatus` üzerinden dışlanır.
 */
export function shopifyOrdersToMetrics(payload = {}, { period, excludeStatuses = ['REFUNDED', 'VOIDED'] } = {}) {
  const orders = payload?.orders?.nodes ?? payload?.data?.orders?.nodes ?? [];
  const excluded = new Set(excludeStatuses);
  const byProduct = new Map();
  let orderCount = 0;
  let grossRevenue = 0;
  let currency = null;

  for (const order of orders) {
    if (excluded.has(order.displayFinancialStatus)) continue;
    orderCount += 1;
    const amount = Number(order.currentTotalPriceSet?.shopMoney?.amount);
    if (Number.isFinite(amount)) grossRevenue += amount;
    currency = currency ?? order.currentTotalPriceSet?.shopMoney?.currencyCode ?? null;
    for (const line of order.lineItems?.nodes ?? []) {
      const productId = line.sku || line.title;
      if (!productId) continue;
      const entry = byProduct.get(productId) ?? { units: 0, orders: 0 };
      entry.units += Number(line.quantity) || 0;
      entry.orders += 1;
      byProduct.set(productId, entry);
    }
  }

  const points = [...byProduct.entries()].flatMap(([productId, entry]) => ([
    { subjectType: 'product', subjectId: productId, metric: 'units_sold', value: entry.units, sampleSize: entry.units, period, source: 'shopify' },
    { subjectType: 'product', subjectId: productId, metric: 'orders', value: entry.orders, sampleSize: entry.orders, period, source: 'shopify' }
  ]));

  points.push({ subjectType: 'channel', subjectId: 'store', metric: 'orders', value: orderCount, sampleSize: orderCount, period, source: 'shopify' });
  points.push({ subjectType: 'channel', subjectId: 'store', metric: 'revenue', value: round(grossRevenue, 2), unit: currency, sampleSize: orderCount, period, source: 'shopify' });
  return points;
}

/** Shopify ürün kataloğunu Twin varlıklarına ve stok metriklerine çevirir. */
export function shopifyProductsToEntities(payload = {}, { period = null } = {}) {
  const nodes = payload?.products?.nodes ?? payload?.data?.products?.nodes ?? [];
  const entities = [];
  const points = [];
  for (const node of nodes) {
    const variant = node.variants?.nodes?.[0] ?? null;
    const id = variant?.sku || node.handle || node.id;
    if (!id) continue;
    entities.push({
      id,
      title: node.title ?? null,
      handle: node.handle ?? null,
      shopifyId: node.id ?? null,
      status: node.status ?? null,
      price: variant?.price ? Number(variant.price) : null,
      inventory: Number.isFinite(Number(node.totalInventory)) ? Number(node.totalInventory) : null
    });
    if (period && Number.isFinite(Number(node.totalInventory))) {
      points.push({ subjectType: 'product', subjectId: id, metric: 'stock_level', value: Number(node.totalInventory), period, source: 'shopify' });
    }
  }
  return { entities, points };
}

/**
 * Search Console searchAnalytics yanıtını organik metriklere çevirir.
 * `keys` dizisi sorgudaki `dimensions` sırasını izler; ilk boyut özne sayılır.
 */
export function searchConsoleToMetrics(response = {}, { period, subjectType = 'page', dimensions = ['page'] } = {}) {
  const rows = response?.data?.rows ?? response?.rows ?? [];
  return rows.flatMap((row) => {
    const keys = row.keys ?? [];
    const subjectId = keys[0];
    if (!subjectId) return [];
    const extra = Object.fromEntries(dimensions.slice(1).map((name, index) => [name, keys[index + 1]]).filter(([, value]) => value));
    const impressions = Number(row.impressions) || 0;
    return [
      { subjectType, subjectId, metric: 'organic_clicks', value: Number(row.clicks) || 0, sampleSize: impressions, period, dimensions: extra, source: 'search_console' },
      { subjectType, subjectId, metric: 'impressions', value: impressions, sampleSize: impressions, period, dimensions: extra, source: 'search_console' },
      { subjectType, subjectId, metric: 'average_position', value: round(Number(row.position) || 0, 2), sampleSize: impressions, period, dimensions: extra, source: 'search_console' }
    ];
  });
}

/**
 * Meta Ads insights yanıtını kampanya metriklerine çevirir.
 * `purchase_roas` Graph API'de dizi olarak döner; ilk değer alınır.
 */
export function metaAdsInsightsToMetrics(response = {}, { period } = {}) {
  const rows = response?.data?.data ?? response?.data ?? [];
  return (Array.isArray(rows) ? rows : []).flatMap((row) => {
    const subjectId = row.campaign_id ?? row.campaign_name;
    if (!subjectId) return [];
    const impressions = Number(row.impressions) || 0;
    const roas = Array.isArray(row.purchase_roas) ? Number(row.purchase_roas[0]?.value) : Number(row.purchase_roas);
    const points = [
      { subjectType: 'campaign', subjectId, metric: 'impressions', value: impressions, sampleSize: impressions, period, dimensions: { channel: 'meta' }, source: 'meta_ads' },
      { subjectType: 'campaign', subjectId, metric: 'ctr', value: round(Number(row.ctr) || 0, 4), sampleSize: impressions, period, dimensions: { channel: 'meta' }, source: 'meta_ads' },
      { subjectType: 'campaign', subjectId, metric: 'spend', value: round(Number(row.spend) || 0, 2), sampleSize: impressions, period, dimensions: { channel: 'meta' }, source: 'meta_ads' }
    ];
    if (Number.isFinite(roas)) points.push({ subjectType: 'campaign', subjectId, metric: 'roas', value: round(roas, 4), sampleSize: impressions, period, dimensions: { channel: 'meta' }, source: 'meta_ads' });
    return points;
  });
}

/**
 * Google Ads GAQL searchStream yanıtını kampanya metriklerine çevirir.
 * searchStream sonucu blok dizisi döndürür; her blokta `results` bulunur.
 * Maliyet `cost_micros` olarak gelir — 1.000.000 mikro = 1 birim.
 */
export function googleAdsPerformanceToMetrics(payload = [], { period } = {}) {
  const blocks = Array.isArray(payload) ? payload : [payload];
  const aggregate = new Map();

  for (const block of blocks) {
    for (const result of block?.results ?? []) {
      const subjectId = String(result.campaign?.id ?? result.campaign?.name ?? '');
      if (!subjectId) continue;
      const entry = aggregate.get(subjectId) ?? { impressions: 0, clicks: 0, costMicros: 0, conversions: 0, conversionsValue: 0, name: result.campaign?.name ?? null };
      entry.impressions += Number(result.metrics?.impressions) || 0;
      entry.clicks += Number(result.metrics?.clicks) || 0;
      entry.costMicros += Number(result.metrics?.costMicros ?? result.metrics?.cost_micros) || 0;
      entry.conversions += Number(result.metrics?.conversions) || 0;
      entry.conversionsValue += Number(result.metrics?.conversionsValue ?? result.metrics?.conversions_value) || 0;
      aggregate.set(subjectId, entry);
    }
  }

  return [...aggregate.entries()].flatMap(([subjectId, entry]) => {
    const spend = round(entry.costMicros / 1_000_000, 2);
    const points = [
      { subjectType: 'campaign', subjectId, metric: 'impressions', value: entry.impressions, sampleSize: entry.impressions, period, dimensions: { channel: 'google' }, source: 'google_ads' },
      { subjectType: 'campaign', subjectId, metric: 'ctr', value: entry.impressions ? round(entry.clicks / entry.impressions, 4) : 0, sampleSize: entry.impressions, period, dimensions: { channel: 'google' }, source: 'google_ads' },
      { subjectType: 'campaign', subjectId, metric: 'spend', value: spend, sampleSize: entry.impressions, period, dimensions: { channel: 'google' }, source: 'google_ads' }
    ];
    if (spend > 0) points.push({ subjectType: 'campaign', subjectId, metric: 'roas', value: round(entry.conversionsValue / spend, 4), sampleSize: entry.impressions, period, dimensions: { channel: 'google' }, source: 'google_ads' });
    return points;
  });
}

/**
 * market-intelligence-engine analizini rakip fiyat metriklerine çevirir.
 * Taban her zaman KENDİ efektif fiyatımızdır; böylece delta doğrudan
 * "rakip bizden ne kadar ucuz" sorusunu cevaplar.
 */
export function marketAnalysisToMetrics(analysis = {}, { period, productId = null } = {}) {
  const subjectId = productId ?? analysis.product?.id ?? analysis.product?.sku ?? null;
  if (!subjectId) return [];
  const ownPrice = Number(analysis.ownOffer?.effectivePrice);
  const currency = analysis.product?.currency ?? 'TRY';
  const points = (analysis.competitorOffers ?? []).map((offer) => ({
    subjectType: 'product',
    subjectId,
    metric: 'competitor_effective_price',
    value: round(Number(offer.effectivePrice) || 0, 2),
    unit: currency,
    period,
    dimensions: { seller: offer.seller },
    source: 'market_observation',
    observedAt: offer.observedAt ?? null
  }));
  if (Number.isFinite(ownPrice)) {
    points.push({ subjectType: 'product', subjectId, metric: 'own_effective_price', value: round(ownPrice, 2), unit: currency, period, source: 'shopify' });
    if (Number.isFinite(analysis.summary?.priceGapPercent)) {
      points.push({ subjectType: 'product', subjectId, metric: 'price_gap_percent', value: round(-analysis.summary.priceGapPercent, 2), unit: '%', period, source: 'market_observation' });
    }
  }
  return points;
}
