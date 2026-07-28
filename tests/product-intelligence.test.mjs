import test from 'node:test';
import assert from 'node:assert/strict';
import { BusinessTwin } from '../src/intelligence/business-twin.mjs';
import { marketAnalysisToMetrics } from '../src/intelligence/connector-metrics.mjs';
import { analyzeProductPerformance, toProductCase } from '../src/intelligence/product-intelligence.mjs';
import { renderRootCauseReport } from '../src/intelligence/root-cause-engine.mjs';
import { analyzeProductMarket } from '../src/market-intelligence-engine.mjs';
import { canTransitionCase, nextCaseActions } from '../src/case-engine.mjs';

const MAY = { start: '2026-05-01T00:00:00.000Z', end: '2026-05-31T00:00:00.000Z' };
const JUNE = { start: '2026-06-01T00:00:00.000Z', end: '2026-06-30T00:00:00.000Z' };
const NOW = new Date('2026-07-01T00:00:00.000Z');
const SKU = 'TRD-SRM-01';

function marketAnalysis(period) {
  return analyzeProductMarket({
    id: SKU,
    name: 'Torriden Serum',
    ownPrice: 900,
    observedAt: period.end,
    offers: [
      { seller: 'RakipA', price: 700, referencePrice: 1_400, previousPrice: 690, historicalMaxPrice: 950, observedAt: period.end },
      { seller: 'RakipB', price: 850, shippingCost: 60, observedAt: period.end }
    ]
  });
}

/**
 * COSMOSKIN Haziran senaryosu: satış düştü, trafik ve organik stabil,
 * rakip fiyat farkı açıldı, retention geriledi, ödeme sağlıklı.
 */
function buildCosmoskinTwin() {
  const twin = new BusinessTwin({ projectId: 'PRJ-COSMOSKIN', name: 'COSMOSKIN', currency: 'TRY' });
  twin.upsertProduct({ id: SKU, title: 'Torriden Serum', price: 900, inventory: 180 });
  twin.upsertCompetitor({ id: 'rakip-a', name: 'RakipA' });

  const series = [
    ['orders', 'shopify', 190, 120, true],
    ['units_sold', 'shopify', 240, 151, true],
    ['product_views', 'ga4', 10_000, 10_050, true],
    ['organic_clicks', 'search_console', 5_000, 4_900, true],
    ['repeat_purchase_rate', 'brevo', 0.19, 0.11, false],
    ['payment_success_rate', 'iyzico', 0.985, 0.982, false],
    ['stock_level', 'shopify', 210, 180, false]
  ];
  for (const [metric, source, mayValue, juneValue, sampled] of series) {
    twin.recordMetric({ subjectId: SKU, metric, value: mayValue, period: MAY, source, sampleSize: sampled ? Math.round(mayValue) : 640 });
    twin.recordMetric({ subjectId: SKU, metric, value: juneValue, period: JUNE, source, sampleSize: sampled ? Math.round(juneValue) : 640 });
  }

  twin.recordMetrics(marketAnalysisToMetrics(
    analyzeProductMarket({ id: SKU, name: 'Torriden Serum', ownPrice: 900, observedAt: MAY.end, offers: [{ seller: 'RakipA', price: 865, observedAt: MAY.end }] }),
    { period: MAY }
  ));
  twin.recordMetrics(marketAnalysisToMetrics(marketAnalysis(JUNE), { period: JUNE }));
  return twin;
}

test('selects the business outcome as the effect, not the largest degradation', () => {
  const twin = buildCosmoskinTwin();
  const report = analyzeProductPerformance({ twin, productId: SKU, period: JUNE, previousPeriod: MAY, caseId: 'DC-COSMO-9', at: NOW });

  assert.equal(report.rootCause.effect.metric.name, 'orders');
  assert.equal(report.rootCause.effect.metric.baseline, 190);
  assert.equal(report.rootCause.effect.metric.deltaPercent, -36.84);
});

test('honours an explicitly requested effect metric', () => {
  const twin = buildCosmoskinTwin();
  const report = analyzeProductPerformance({ twin, productId: SKU, period: JUNE, previousPeriod: MAY, effectMetric: 'units_sold', at: NOW });
  assert.equal(report.rootCause.effect.metric.name, 'units_sold');
});

test('produces a ranked root cause report for the COSMOSKIN product case', () => {
  const twin = buildCosmoskinTwin();
  const report = analyzeProductPerformance({ twin, productId: SKU, period: JUNE, previousPeriod: MAY, marketAnalysis: marketAnalysis(JUNE), caseId: 'DC-COSMO-9', at: NOW });
  const categories = report.rootCause.hypotheses.map((item) => item.category);

  assert.ok(categories.includes('pricing'), 'rakip fiyat farkı açıldıysa fiyat hipotezi üretilmeli');
  assert.ok(categories.includes('crm'), 'retention düştüyse CRM hipotezi üretilmeli');
  assert.ok(!categories.includes('seo'), 'organik stabilse SEO hipotezi üretilmemeli');
  assert.ok(!categories.includes('traffic'), 'ürün görüntüleme stabilse talep hipotezi üretilmemeli');
  assert.ok(report.rootCause.hypotheses.every((item) => item.supportingEvidence.length > 0));
});

test('carries market anomalies into the graph as findings, not as metrics', () => {
  const twin = buildCosmoskinTwin();
  const report = analyzeProductPerformance({ twin, productId: SKU, period: JUNE, previousPeriod: MAY, marketAnalysis: marketAnalysis(JUNE), at: NOW });
  const findings = report.graph.query({ kind: 'finding' });

  assert.ok(findings.length > 0);
  assert.ok(findings.every((node) => node.source === 'market_observation'));
  assert.ok(findings.every((node) => node.period.start === JUNE.start), 'anomali analiz dönemine bağlanmalı');
  const pricing = report.rootCause.hypotheses.find((item) => item.category === 'pricing');
  assert.ok(pricing.supportingEvidence.some((item) => item.kind === 'finding'));
});

test('reports headline outcome metrics alongside the analysis', () => {
  const twin = buildCosmoskinTwin();
  const report = analyzeProductPerformance({ twin, productId: SKU, period: JUNE, previousPeriod: MAY, at: NOW });
  const orders = report.headline.find((item) => item.metric === 'orders');

  assert.equal(orders.value, 120);
  assert.equal(orders.baseline, 190);
  assert.equal(orders.source, 'shopify');
  assert.ok(report.headline.some((item) => item.metric === 'units_sold'));
  assert.ok(!report.headline.some((item) => item.metric === 'stock_level'), 'stok bir sonuç metriği değil');
});

test('returns an explicit no-signal report when nothing degraded', () => {
  const twin = new BusinessTwin({ projectId: 'PRJ-COSMOSKIN' });
  twin.upsertProduct({ id: SKU, title: 'Torriden Serum' });
  twin.recordMetric({ subjectId: SKU, metric: 'orders', value: 190, period: MAY, source: 'shopify', sampleSize: 190 });
  twin.recordMetric({ subjectId: SKU, metric: 'orders', value: 205, period: JUNE, source: 'shopify', sampleSize: 205 });

  const report = analyzeProductPerformance({ twin, productId: SKU, period: JUNE, previousPeriod: MAY, at: NOW });
  assert.equal(report.rootCause.effect, null);
  assert.equal(report.rootCause.hypotheses.length, 0);
  assert.equal(report.rootCause.summary.inconclusive, true);
  assert.match(report.rootCause.summary.verdict, /bozulma sinyali bulunmadı/);
  assert.equal(report.headline.find((item) => item.metric === 'orders').deltaPercent, 7.89);
});

test('validates its inputs', () => {
  assert.throws(() => analyzeProductPerformance({ productId: SKU, period: JUNE }), /Business Twin is required/);
  assert.throws(() => analyzeProductPerformance({ twin: new BusinessTwin(), period: JUNE }), /productId is required/);
  assert.throws(() => analyzeProductPerformance({ twin: new BusinessTwin(), productId: SKU }), /requires a period/);
});

// --- Product Case → mevcut Case Engine --------------------------------------

test('maps the report onto a case the existing Case Engine accepts', () => {
  const twin = buildCosmoskinTwin();
  const report = analyzeProductPerformance({ twin, productId: SKU, period: JUNE, previousPeriod: MAY, marketAnalysis: marketAnalysis(JUNE), caseId: 'DC-COSMO-9', at: NOW });
  const courtCase = toProductCase(report, { branch: 'main' });

  assert.equal(courtCase.id, 'DC-COSMO-9');
  assert.equal(courtCase.domain, 'commerce');
  assert.equal(courtCase.risk, 'high', 'orders %36.8 düştüyse etki yüksek');
  assert.equal(courtCase.protectedDomain, true, 'ticaret vakası insan onayı gerektirir');
  assert.equal(courtCase.status, 'proposed');
  assert.match(courtCase.title, /Torriden Serum · orders %36\.8 düşüş/);
  assert.equal(courtCase.subject.id, SKU);

  assert.equal(canTransitionCase(courtCase.status, 'accepted'), true);
  assert.equal(canTransitionCase(courtCase.status, 'resolved'), false);
  assert.deepEqual(nextCaseActions(courtCase), ['accept', 'dismiss', 'controlled_fix']);
});

test('derives a case id when none was supplied', () => {
  const twin = buildCosmoskinTwin();
  const report = analyzeProductPerformance({ twin, productId: SKU, period: JUNE, previousPeriod: MAY, at: NOW });
  assert.equal(toProductCase(report).id, 'DC-PRD-TRD-SRM-01');
});

test('demands evidence separation instead of action when the analysis is not decisive', () => {
  const twin = buildCosmoskinTwin();
  const report = analyzeProductPerformance({ twin, productId: SKU, period: JUNE, previousPeriod: MAY, marketAnalysis: marketAnalysis(JUNE), at: NOW });
  const courtCase = toProductCase(report);

  if (report.rootCause.summary.decisive) {
    assert.match(courtCase.acceptanceCriteria[0], /kök neden kabul edildi/);
    assert.match(courtCase.acceptanceCriteria.at(-1), /yeniden ölçülmeli/);
  } else {
    assert.match(courtCase.acceptanceCriteria[0], /ayrıştırılmalı/);
    assert.match(courtCase.acceptanceCriteria.at(-1), /otomatik aksiyon uygulanmamalı/);
  }
  assert.equal(courtCase.rootCause.decisive, report.rootCause.summary.decisive);
});

test('lets a learned historical pattern make the analysis decisive', () => {
  const twin = buildCosmoskinTwin();
  const neutral = analyzeProductPerformance({ twin, productId: SKU, period: JUNE, previousPeriod: MAY, marketAnalysis: marketAnalysis(JUNE), at: NOW });
  const learned = analyzeProductPerformance({ twin, productId: SKU, period: JUNE, previousPeriod: MAY, marketAnalysis: marketAnalysis(JUNE), historicalPatterns: { pricing: 1 }, at: NOW });

  const before = neutral.rootCause.hypotheses.find((item) => item.category === 'pricing').confidence.score;
  const after = learned.rootCause.hypotheses.find((item) => item.category === 'pricing').confidence.score;
  assert.ok(after > before, 'geçmiş başarı örüntüsü güveni yükseltmeli');
  assert.equal(learned.rootCause.hypotheses[0].category, 'pricing');
});

test('renders the product case as a readable root cause report', () => {
  const twin = buildCosmoskinTwin();
  const report = analyzeProductPerformance({ twin, productId: SKU, period: JUNE, previousPeriod: MAY, marketAnalysis: marketAnalysis(JUNE), at: NOW });
  const rendered = renderRootCauseReport(report.rootCause);

  assert.match(rendered, /ROOT CAUSE REPORT/);
  assert.match(rendered, /Torriden Serum · orders: 120 ↓ %36\.8/);
  assert.match(rendered, /Değişim: orders -36\.84%/);
});
