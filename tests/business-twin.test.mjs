import test from 'node:test';
import assert from 'node:assert/strict';
import { BusinessTwin } from '../src/intelligence/business-twin.mjs';
import {
  ga4ReportToMetrics,
  googleAdsPerformanceToMetrics,
  marketAnalysisToMetrics,
  metaAdsInsightsToMetrics,
  searchConsoleToMetrics,
  shopifyOrdersToMetrics,
  shopifyProductsToEntities
} from '../src/intelligence/connector-metrics.mjs';
import { analyzeProductMarket } from '../src/market-intelligence-engine.mjs';

const JUNE = { start: '2026-06-01T00:00:00.000Z', end: '2026-06-30T00:00:00.000Z' };
const MAY = { start: '2026-05-01T00:00:00.000Z', end: '2026-05-31T00:00:00.000Z' };

// --- entity model -----------------------------------------------------------

test('upserts entities without duplicating and preserves creation time', () => {
  const twin = new BusinessTwin({ projectId: 'PRJ-COSMOSKIN', name: 'COSMOSKIN' });
  const first = twin.upsertProduct({ id: 'TRD-SRM-01', title: 'Torriden Serum', price: 900 });
  const second = twin.upsertProduct({ id: 'TRD-SRM-01', price: 850, inventory: 42 });

  assert.equal(twin.listEntities('product').length, 1);
  assert.equal(second.createdAt, first.createdAt);
  assert.equal(second.price, 850);
  assert.equal(second.label, 'Torriden Serum', 'kısmi güncelleme mevcut etiketi silmemeli');
  assert.equal(second.inventory, 42);
});

test('rejects unsupported entity types and missing ids', () => {
  const twin = new BusinessTwin();
  assert.throws(() => twin.upsertEntity('warehouse', { id: 'x' }), /Unsupported entity type/);
  assert.throws(() => twin.upsertProduct({ title: 'no id' }), /requires an id/);
});

// --- metric series ----------------------------------------------------------

test('deduplicates metric points by subject, metric, dimensions and period', () => {
  const twin = new BusinessTwin();
  twin.recordMetric({ subjectId: 'p1', metric: 'orders', value: 120, period: JUNE, source: 'shopify' });
  twin.recordMetric({ subjectId: 'p1', metric: 'orders', value: 125, period: JUNE, source: 'shopify' });
  twin.recordMetric({ subjectId: 'p1', metric: 'orders', value: 40, period: JUNE, source: 'shopify', dimensions: { channel: 'organic' } });

  assert.equal(twin.points.size, 2, 'aynı kırılım güncellenir, farklı kırılım ayrı nokta olur');
  assert.equal(twin.series({ subjectId: 'p1', metric: 'orders', dimensions: {} })[0].value, 125);
});

test('requires a period and a source for every metric point', () => {
  const twin = new BusinessTwin();
  assert.throws(() => twin.recordMetric({ subjectId: 'p1', metric: 'orders', value: 1, source: 'shopify' }), /requires a period/);
  assert.throws(() => twin.recordMetric({ subjectId: 'p1', metric: 'orders', value: 1, period: JUNE }), /requires a source/);
});

test('compares against the previous point in the series by default', () => {
  const twin = new BusinessTwin();
  twin.upsertProduct({ id: 'p1', title: 'Serum' });
  twin.recordMetric({ subjectId: 'p1', metric: 'orders', value: 190, period: MAY, source: 'shopify' });
  twin.recordMetric({ subjectId: 'p1', metric: 'orders', value: 120, period: JUNE, source: 'shopify' });

  const comparison = twin.comparePeriods({ subjectId: 'p1', metric: 'orders', period: JUNE });
  assert.equal(comparison.metric.value, 120);
  assert.equal(comparison.metric.baseline, 190);
  assert.equal(comparison.baselinePoint.period.start, MAY.start);
  assert.equal(twin.comparePeriods({ subjectId: 'p1', metric: 'orders', period: MAY }).metric.baseline, null);
});

test('returns null when the requested period was never measured', () => {
  const twin = new BusinessTwin();
  twin.recordMetric({ subjectId: 'p1', metric: 'orders', value: 190, period: MAY, source: 'shopify' });
  assert.equal(twin.comparePeriods({ subjectId: 'p1', metric: 'orders', period: JUNE }), null);
});

// --- evidence projection ----------------------------------------------------

test('projects the twin into an evidence graph with period-over-period baselines', () => {
  const twin = new BusinessTwin({ projectId: 'PRJ-1' });
  twin.upsertProduct({ id: 'p1', title: 'Torriden Serum' });
  twin.recordMetric({ subjectId: 'p1', metric: 'orders', value: 190, sampleSize: 190, period: MAY, source: 'shopify' });
  twin.recordMetric({ subjectId: 'p1', metric: 'orders', value: 120, sampleSize: 120, period: JUNE, source: 'shopify' });

  const graph = twin.toEvidenceGraph({ period: JUNE, caseId: 'DC-1' });
  const nodes = graph.listEvidence();
  assert.equal(nodes.length, 1, 'yalnızca istenen dönemin noktaları kanıta çevrilir');
  assert.equal(nodes[0].metric.baseline, 190);
  assert.equal(nodes[0].metric.deltaPercent, -36.84);
  assert.equal(nodes[0].class, 'business');
  assert.equal(nodes[0].provenance.caseId, 'DC-1');
  assert.match(nodes[0].label, /Torriden Serum · orders: 120 ↓ %36\.8/);
});

test('carries metrics that have no baseline but marks them lower quality', () => {
  const twin = new BusinessTwin();
  twin.recordMetric({ subjectId: 'p1', metric: 'orders', value: 120, sampleSize: 120, period: JUNE, source: 'shopify' });
  const [node] = twin.toEvidenceGraph({ period: JUNE }).listEvidence();
  assert.equal(node.metric.baseline, null);
  assert.ok(node.quality < 1);
});

test('round-trips through JSON', () => {
  const twin = new BusinessTwin({ projectId: 'PRJ-1', name: 'COSMOSKIN' });
  twin.upsertProduct({ id: 'p1', title: 'Serum' });
  twin.recordMetric({ subjectId: 'p1', metric: 'orders', value: 120, period: JUNE, source: 'shopify' });
  const restored = BusinessTwin.fromJSON(JSON.parse(JSON.stringify(twin.toJSON())));
  assert.deepEqual(restored.snapshot(), twin.snapshot());
  assert.equal(restored.getEntity('product', 'p1').label, 'Serum');
});

test('summarizes what the twin knows', () => {
  const twin = new BusinessTwin({ projectId: 'PRJ-1' });
  twin.upsertProduct({ id: 'p1', title: 'Serum' });
  twin.upsertCompetitor({ id: 'rakip-a', name: 'RakipA' });
  twin.recordMetric({ subjectId: 'p1', metric: 'orders', value: 120, period: JUNE, source: 'shopify' });
  twin.recordMetric({ subjectId: 'p1', metric: 'sessions', value: 900, period: JUNE, source: 'ga4' });

  const snapshot = twin.snapshot();
  assert.equal(snapshot.entities.products, 1);
  assert.equal(snapshot.entities.competitors, 1);
  assert.equal(snapshot.metricPoints, 2);
  assert.deepEqual(snapshot.sources, ['ga4', 'shopify']);
});

// --- connector adapters -----------------------------------------------------

test('maps a GA4 runReport response onto canonical metric names', () => {
  const report = {
    propertyId: '123',
    dimensionHeaders: [{ name: 'itemId' }, { name: 'sessionDefaultChannelGroup' }],
    metricHeaders: [{ name: 'itemViews' }, { name: 'itemRevenue' }, { name: 'itemsPurchased' }],
    rows: [
      { dimensionValues: [{ value: 'TRD-SRM-01' }, { value: 'Organic Search' }], metricValues: [{ value: '10050' }, { value: '84000' }, { value: '120' }] },
      { dimensionValues: [{ value: '' }, { value: 'Direct' }], metricValues: [{ value: '10' }, { value: '0' }, { value: '0' }] }
    ],
    rowCount: 2
  };
  const points = ga4ReportToMetrics(report, { period: JUNE });

  assert.equal(points.length, 3, 'öznesi olmayan satır atlanır');
  assert.deepEqual(points.map((item) => item.metric), ['product_views', 'revenue', 'units_sold']);
  assert.equal(points[0].subjectId, 'TRD-SRM-01');
  assert.deepEqual(points[0].dimensions, { sessionDefaultChannelGroup: 'Organic Search' });
  assert.equal(points[0].sampleSize, 10_050);
  assert.equal(points.every((item) => item.source === 'ga4'), true);
});

test('aggregates Shopify orders per product and excludes refunded orders', () => {
  const payload = {
    orders: {
      nodes: [
        { id: '1', displayFinancialStatus: 'PAID', currentTotalPriceSet: { shopMoney: { amount: '900.00', currencyCode: 'TRY' } }, lineItems: { nodes: [{ title: 'Serum', quantity: 1, sku: 'TRD-SRM-01' }] } },
        { id: '2', displayFinancialStatus: 'PAID', currentTotalPriceSet: { shopMoney: { amount: '1800.00', currencyCode: 'TRY' } }, lineItems: { nodes: [{ title: 'Serum', quantity: 2, sku: 'TRD-SRM-01' }] } },
        { id: '3', displayFinancialStatus: 'REFUNDED', currentTotalPriceSet: { shopMoney: { amount: '900.00', currencyCode: 'TRY' } }, lineItems: { nodes: [{ title: 'Serum', quantity: 1, sku: 'TRD-SRM-01' }] } }
      ]
    }
  };
  const points = shopifyOrdersToMetrics(payload, { period: JUNE });
  const units = points.find((item) => item.subjectId === 'TRD-SRM-01' && item.metric === 'units_sold');
  const revenue = points.find((item) => item.subjectId === 'store' && item.metric === 'revenue');

  assert.equal(units.value, 3, 'iade edilen sipariş sayılmaz');
  assert.equal(revenue.value, 2_700);
  assert.equal(revenue.unit, 'TRY');
  assert.equal(points.find((item) => item.subjectId === 'store' && item.metric === 'orders').value, 2);
});

test('maps a Shopify product catalogue into entities and stock levels', () => {
  const payload = { products: { nodes: [{ id: 'gid://1', title: 'Torriden Serum', handle: 'torriden-serum', status: 'ACTIVE', totalInventory: 42, variants: { nodes: [{ id: 'v1', price: '900.00', inventoryQuantity: 42, title: 'Default' }] } }] } };
  const { entities, points } = shopifyProductsToEntities(payload, { period: JUNE });

  assert.equal(entities[0].id, 'torriden-serum', 'SKU yoksa handle, o da yoksa Shopify id kullanılır');
  assert.equal(entities[0].shopifyId, 'gid://1');
  assert.equal(entities[0].price, 900);
  assert.equal(points[0].metric, 'stock_level');
  assert.equal(points[0].value, 42);
  assert.equal(shopifyProductsToEntities(payload).points.length, 0, 'dönem verilmezse stok noktası üretilmez');
});

test('maps Search Console rows into organic metrics', () => {
  const response = { ok: true, data: { rows: [{ keys: ['https://cosmoskin.com/torriden-serum', 'tr'], clicks: 4_900, impressions: 61_000, ctr: 0.08, position: 4.2 }] } };
  const points = searchConsoleToMetrics(response, { period: JUNE, dimensions: ['page', 'country'] });

  assert.deepEqual(points.map((item) => item.metric), ['organic_clicks', 'impressions', 'average_position']);
  assert.equal(points[2].value, 4.2);
  assert.deepEqual(points[0].dimensions, { country: 'tr' });
  assert.equal(points[0].sampleSize, 61_000);
});

test('maps Meta Ads insights including the array-shaped purchase_roas', () => {
  const response = { data: { data: [{ campaign_id: '120', campaign_name: 'Haziran', impressions: '250000', clicks: '3200', ctr: '1.28', spend: '18400.55', purchase_roas: [{ action_type: 'omni_purchase', value: '1.82' }] }] } };
  const points = metaAdsInsightsToMetrics(response, { period: JUNE });

  assert.equal(points.find((item) => item.metric === 'roas').value, 1.82);
  assert.equal(points.find((item) => item.metric === 'spend').value, 18_400.55);
  assert.equal(points.every((item) => item.dimensions.channel === 'meta'), true);
  assert.equal(points.every((item) => item.subjectType === 'campaign'), true);
});

test('aggregates Google Ads searchStream blocks and converts cost micros', () => {
  const payload = [
    { results: [{ campaign: { id: '77', name: 'Marka' }, metrics: { impressions: '1000', clicks: '50', costMicros: '5000000', conversions: '4', conversionsValue: '20000' } }] },
    { results: [{ campaign: { id: '77', name: 'Marka' }, metrics: { impressions: '1000', clicks: '30', costMicros: '5000000', conversions: '2', conversionsValue: '10000' } }] }
  ];
  const points = googleAdsPerformanceToMetrics(payload, { period: JUNE });

  assert.equal(points.find((item) => item.metric === 'impressions').value, 2_000, 'bloklar toplanmalı');
  assert.equal(points.find((item) => item.metric === 'spend').value, 10, 'cost_micros 1.000.000 ile bölünür');
  assert.equal(points.find((item) => item.metric === 'ctr').value, 0.04);
  assert.equal(points.find((item) => item.metric === 'roas').value, 3_000);
});

test('maps market intelligence output into pricing metrics with a signed gap', () => {
  const analysis = analyzeProductMarket({
    id: 'TRD-SRM-01', name: 'Torriden Serum', ownPrice: 900, observedAt: JUNE.end,
    offers: [{ seller: 'RakipA', price: 700, observedAt: JUNE.end }, { seller: 'RakipB', price: 850, shippingCost: 60, observedAt: JUNE.end }]
  });
  const points = marketAnalysisToMetrics(analysis, { period: JUNE });

  assert.equal(points.filter((item) => item.metric === 'competitor_effective_price').length, 2);
  assert.equal(points.find((item) => item.metric === 'own_effective_price').value, 900);
  const gap = points.find((item) => item.metric === 'price_gap_percent');
  assert.ok(gap.value < 0, 'biz pahalıysak gap negatif olmalı');
  assert.equal(gap.value, -analysis.summary.priceGapPercent);
  assert.deepEqual([...new Set(points.map((item) => item.subjectId))], ['TRD-SRM-01']);
});

test('returns no pricing metrics when the analysis has no product identity', () => {
  assert.deepEqual(marketAnalysisToMetrics({ ownOffer: { effectivePrice: 100 } }, { period: JUNE }), []);
});

test('feeds adapter output straight into the twin', () => {
  const twin = new BusinessTwin({ projectId: 'PRJ-COSMOSKIN' });
  twin.recordMetrics(ga4ReportToMetrics({
    dimensionHeaders: [{ name: 'itemId' }],
    metricHeaders: [{ name: 'itemViews' }],
    rows: [{ dimensionValues: [{ value: 'TRD-SRM-01' }], metricValues: [{ value: '10050' }] }]
  }, { period: JUNE }));
  twin.recordMetrics(shopifyOrdersToMetrics({ orders: { nodes: [{ displayFinancialStatus: 'PAID', currentTotalPriceSet: { shopMoney: { amount: '900', currencyCode: 'TRY' } }, lineItems: { nodes: [{ sku: 'TRD-SRM-01', quantity: 1 }] } }] } }, { period: JUNE }));

  assert.equal(twin.series({ subjectId: 'TRD-SRM-01' }).length, 3);
  assert.deepEqual(twin.snapshot().sources, ['ga4', 'shopify']);
});
