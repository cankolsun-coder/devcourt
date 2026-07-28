import test from 'node:test';
import assert from 'node:assert/strict';
import { EvidenceGraph, scoreTemporalCorrelation } from '../src/intelligence/evidence-graph.mjs';
import { DEFAULT_CONFIDENCE_WEIGHTS, computeConfidence, statusForConfidence } from '../src/intelligence/confidence.mjs';
import { categorizeEvidence, classifyEvidenceStance, generateHypotheses } from '../src/intelligence/hypothesis.mjs';
import { analyzeRootCause, renderRootCauseReport } from '../src/intelligence/root-cause-engine.mjs';

const NOW = new Date('2026-07-01T00:00:00.000Z');
const PERIOD = { start: '2026-06-01T00:00:00.000Z', end: '2026-06-30T00:00:00.000Z' };
const PRODUCT = { type: 'product', id: 'torriden-serum', label: 'Torriden Serum' };

// --- temporal correlation ---------------------------------------------------

test('scores temporal correlation with exponential decay over the causal window', () => {
  const effect = { class: 'business', observedAt: '2026-06-10T00:00:00.000Z' };
  const sameDay = { class: 'external', observedAt: '2026-06-10T00:00:00.000Z' };
  const oneWindow = { class: 'external', observedAt: '2026-06-08T00:00:00.000Z' };
  const twoWindows = { class: 'external', observedAt: '2026-06-06T00:00:00.000Z' };

  assert.equal(scoreTemporalCorrelation(sameDay, effect, { windowHours: 48 }), 1);
  assert.equal(scoreTemporalCorrelation(oneWindow, effect, { windowHours: 48 }), 0.5);
  assert.equal(scoreTemporalCorrelation(twoWindows, effect, { windowHours: 48 }), 0.25);
});

test('tolerates observation lag but rejects causes discovered far after the effect', () => {
  const effect = { class: 'business', observedAt: '2026-06-10T00:00:00.000Z' };
  const slightlyLate = { class: 'external', observedAt: '2026-06-10T03:00:00.000Z' };
  const farLate = { class: 'external', observedAt: '2026-06-11T00:00:00.000Z' };

  assert.ok(scoreTemporalCorrelation(slightlyLate, effect, { windowHours: 48 }) > 0.6, 'gözlem gecikmesi nedeni elemez');
  assert.ok(scoreTemporalCorrelation(slightlyLate, effect, { windowHours: 48 }) < 1, 'ama tam puan da almaz');
  assert.equal(scoreTemporalCorrelation(farLate, effect, { windowHours: 48 }), 0);
});

test('anchors causality to when the phenomenon started, not when it was reported', () => {
  const cause = { class: 'external', period: { start: '2026-06-01T00:00:00.000Z', end: '2026-06-30T00:00:00.000Z' }, observedAt: '2026-07-15T00:00:00.000Z' };
  const effect = { class: 'business', period: { start: '2026-06-02T00:00:00.000Z', end: '2026-06-30T00:00:00.000Z' }, observedAt: '2026-07-20T00:00:00.000Z' };
  assert.ok(scoreTemporalCorrelation(cause, effect, { windowHours: 48 }) > 0.6);
});

test('falls back to the evidence class window when none is given', () => {
  const cause = { class: 'technical', observedAt: '2026-06-09T12:00:00.000Z' };
  const effect = { class: 'technical', observedAt: '2026-06-10T00:00:00.000Z' };
  assert.equal(scoreTemporalCorrelation(cause, effect), 0.5, 'technical varsayılan penceresi 12 saat');
});

// --- confidence -------------------------------------------------------------

test('weights confidence components and keeps every term explainable', () => {
  const graph = new EvidenceGraph();
  const effect = graph.addEvidence({ source: 'shopify', kind: 'metric', label: 'Sipariş düşüşü', subject: PRODUCT, period: PERIOD, metric: { name: 'orders', value: 120, baseline: 190, sampleSize: 120 } });
  const cause = graph.addEvidence({ source: 'market_observation', kind: 'metric', label: 'Rakip ucuz', subject: PRODUCT, period: PERIOD, dimensions: { seller: 'RakipA' }, metric: { name: 'competitor_effective_price', value: 700, baseline: 900 } });

  const confidence = computeConfidence({ supporting: [{ node: cause }], effect, causalWindowHours: 24, at: NOW });
  assert.deepEqual(Object.keys(confidence.components).sort(), ['historical', 'impact', 'quality', 'quantity', 'temporal']);
  assert.equal(confidence.explanation.components.length, 4, 'impact ağırlığı varsayılan olarak 0');
  assert.ok(confidence.explanation.components.every((item) => item.contribution <= item.weight));
  assert.equal(confidence.contradiction.ratio, 0);
  assert.equal(confidence.percent, Math.round(confidence.score * 100));
  assert.ok(confidence.score > 0 && confidence.score < 1);
});

test('a single piece of evidence cannot produce high confidence', () => {
  const graph = new EvidenceGraph();
  const effect = graph.addEvidence({ source: 'shopify', kind: 'metric', label: 'Düşüş', period: PERIOD, metric: { name: 'orders', value: 100, baseline: 200 } });
  const one = graph.addEvidence({ source: 'market_observation', kind: 'finding', label: 'Tek gözlem', period: PERIOD });
  const single = computeConfidence({ supporting: [{ node: one }], effect, at: NOW });

  const many = computeConfidence({
    supporting: [1, 2, 3, 4, 5].map((index) => ({ node: graph.addEvidence({ source: 'market_observation', kind: 'finding', label: `Gözlem ${index}`, dimensions: { n: index }, period: PERIOD }) })),
    effect,
    at: NOW
  });
  assert.ok(many.components.quantity > single.components.quantity);
  assert.ok(many.score > single.score);
  assert.ok(single.score < 0.6, 'tek kanıt yüksek güven üretemez');
});

test('contradicting evidence multiplicatively suppresses the score without going negative', () => {
  const graph = new EvidenceGraph();
  const effect = graph.addEvidence({ source: 'shopify', kind: 'metric', label: 'Düşüş', period: PERIOD, metric: { name: 'orders', value: 100, baseline: 200 } });
  const support = [1, 2, 3].map((index) => ({ node: graph.addEvidence({ source: 'market_observation', kind: 'finding', label: `Destek ${index}`, dimensions: { n: index }, period: PERIOD }) }));
  const counter = [1, 2, 3, 4].map((index) => ({ node: graph.addEvidence({ source: 'shopify', kind: 'finding', label: `Çelişki ${index}`, dimensions: { n: index }, period: PERIOD }) }));

  const clean = computeConfidence({ supporting: support, effect, at: NOW });
  const conflicted = computeConfidence({ supporting: support, contradicting: counter, effect, at: NOW });

  assert.ok(conflicted.score < clean.score);
  assert.ok(conflicted.score >= 0);
  assert.ok(conflicted.contradiction.ratio > 0.5, 'daha güvenilir kaynaktan gelen çelişki baskın olmalı');
  assert.match(conflicted.explanation.statements[1], /çelişen kanıt/);
});

test('marks temporal correlation as unmeasured instead of silently assuming it', () => {
  const graph = new EvidenceGraph();
  const node = graph.addEvidence({ source: 'ga4', kind: 'finding', label: 'Bulgu', period: PERIOD });
  const confidence = computeConfidence({ supporting: [{ node }], effect: null, at: NOW });
  assert.equal(confidence.temporalCoverage, 'unmeasured');
  assert.equal(confidence.components.temporal, 0.5);
  assert.match(confidence.explanation.components.find((item) => item.component === 'temporal').note, /ölçülemedi/);
});

test('normalizes custom weights so the score stays comparable', () => {
  const graph = new EvidenceGraph();
  const effect = graph.addEvidence({ source: 'shopify', kind: 'metric', label: 'Düşüş', period: PERIOD, metric: { name: 'orders', value: 100, baseline: 200 } });
  const node = graph.addEvidence({ source: 'ga4', kind: 'finding', label: 'Bulgu', period: PERIOD });
  const custom = computeConfidence({ supporting: [{ node }], effect, weights: { quality: 10, quantity: 10, temporal: 10, historical: 10, impact: 0 }, at: NOW });
  const total = Object.values(custom.weights).reduce((sum, value) => sum + value, 0);
  assert.ok(Math.abs(total - 1) < 0.01);
  assert.equal(DEFAULT_CONFIDENCE_WEIGHTS.impact, 0, 'iş etkisi varsayılan olarak güven formülünde değil');
});

test('maps confidence to a hypothesis lifecycle status', () => {
  assert.equal(statusForConfidence(0.9, { supportingCount: 3 }), 'supported');
  assert.equal(statusForConfidence(0.5, { supportingCount: 3 }), 'investigating');
  assert.equal(statusForConfidence(0.3, { supportingCount: 3 }), 'inconclusive');
  assert.equal(statusForConfidence(0.1, { supportingCount: 3 }), 'refuted');
  assert.equal(statusForConfidence(0.9, { supportingCount: 0 }), 'proposed');
});

// --- hypothesis classification ---------------------------------------------

test('categorizes evidence by metric name before falling back to source', () => {
  assert.equal(categorizeEvidence({ source: 'market_observation', metric: { name: 'competitor_effective_price' } }), 'pricing');
  assert.equal(categorizeEvidence({ source: 'iyzico', metric: { name: 'payment_success_rate' } }), 'checkout');
  assert.equal(categorizeEvidence({ source: 'brevo', metric: null }), 'crm');
  assert.equal(categorizeEvidence({ source: 'market_observation', kind: 'finding', data: { type: 'discount_framing' } }), 'pricing');
  assert.equal(categorizeEvidence({ source: 'unheard_of', metric: null }), null);
});

test('treats a healthy metric as evidence AGAINST its own hypothesis', () => {
  const degraded = { kind: 'metric', metric: { name: 'payment_success_rate', deltaPercent: -18 } };
  const healthy = { kind: 'metric', metric: { name: 'payment_success_rate', deltaPercent: -0.3 } };
  const improved = { kind: 'metric', metric: { name: 'payment_success_rate', deltaPercent: 4.2 } };
  assert.equal(classifyEvidenceStance(degraded), 'supports');
  assert.equal(classifyEvidenceStance(healthy), 'contradicts');
  assert.equal(classifyEvidenceStance(improved), 'contradicts');
});

test('respects lower-is-better metrics and context metrics', () => {
  assert.equal(classifyEvidenceStance({ kind: 'metric', metric: { name: 'failed_transactions', deltaPercent: 40 } }), 'supports');
  assert.equal(classifyEvidenceStance({ kind: 'metric', metric: { name: 'failed_transactions', deltaPercent: -40 } }), 'contradicts');
  assert.equal(classifyEvidenceStance({ kind: 'metric', metric: { name: 'own_effective_price', deltaPercent: -30 } }), 'neutral');
  assert.equal(classifyEvidenceStance({ kind: 'metric', metric: { name: 'conversion_rate', deltaPercent: -30 } }), 'neutral', 'dönüşüm sonucun kendisidir, sebebi değil');
});

test('reads competitor pricing direction from our own price as the baseline', () => {
  const cheaper = { kind: 'metric', metric: { name: 'competitor_effective_price', deltaPercent: -22 } };
  const pricier = { kind: 'metric', metric: { name: 'competitor_effective_price', deltaPercent: 15 } };
  assert.equal(classifyEvidenceStance(cheaper), 'supports', 'rakip bizden ucuzsa fiyat hipotezini destekler');
  assert.equal(classifyEvidenceStance(pricier), 'contradicts');
});

// --- end to end: COSMOSKIN ürün satış düşüşü --------------------------------

function buildCosmoskinGraph() {
  const graph = new EvidenceGraph({ caseId: 'DC-COSMO-1', projectId: 'PRJ-COSMOSKIN' });
  const effect = graph.addEvidence({
    source: 'shopify', kind: 'metric', label: 'Torriden Serum · sipariş adedi 30 günde düştü',
    subject: PRODUCT, period: PERIOD, observedAt: '2026-06-30T00:00:00.000Z',
    metric: { name: 'orders', value: 120, baseline: 190, unit: 'adet', sampleSize: 120 }
  });
  const evidence = {
    competitorPrice: graph.addEvidence({ source: 'market_observation', kind: 'metric', label: 'RakipA efektif fiyatı bizden %22 düşük', subject: PRODUCT, dimensions: { seller: 'RakipA' }, period: PERIOD, observedAt: '2026-06-28T00:00:00.000Z', metric: { name: 'competitor_effective_price', value: 700, baseline: 900, unit: 'TRY' } }),
    competitorCampaign: graph.addEvidence({ source: 'market_observation', kind: 'finding', label: 'RakipA kampanya referans fiyatını şişirmiş', subject: PRODUCT, dimensions: { seller: 'RakipA', anomaly: 'inflated_reference_price' }, period: PERIOD, observedAt: '2026-06-28T00:00:00.000Z', data: { type: 'inflated_reference_price', seller: 'RakipA' } }),
    retention: graph.addEvidence({ source: 'brevo', kind: 'metric', label: 'Tekrar satın alma oranı düştü', subject: PRODUCT, period: PERIOD, observedAt: '2026-06-29T00:00:00.000Z', metric: { name: 'repeat_purchase_rate', value: 0.11, baseline: 0.19, sampleSize: 640 } }),
    failedPayments: graph.addEvidence({ source: 'iyzico', kind: 'metric', label: 'Başarısız ödeme adedi arttı', subject: PRODUCT, period: PERIOD, observedAt: '2026-06-30T00:00:00.000Z', metric: { name: 'failed_transactions', value: 42, baseline: 30, sampleSize: 42 } }),
    paymentHealth: graph.addEvidence({ source: 'iyzico', kind: 'metric', label: 'Ödeme başarı oranı normal', subject: PRODUCT, period: PERIOD, observedAt: '2026-06-30T00:00:00.000Z', metric: { name: 'payment_success_rate', value: 0.982, baseline: 0.985, sampleSize: 2_300 } }),
    organic: graph.addEvidence({ source: 'search_console', kind: 'metric', label: 'Organik tıklama stabil', subject: PRODUCT, period: PERIOD, observedAt: '2026-06-30T00:00:00.000Z', metric: { name: 'organic_clicks', value: 4_900, baseline: 5_000, sampleSize: 4_900 } }),
    traffic: graph.addEvidence({ source: 'ga4', kind: 'metric', label: 'Ürün sayfası görüntülenmesi stabil', subject: PRODUCT, period: PERIOD, observedAt: '2026-06-30T00:00:00.000Z', metric: { name: 'product_views', value: 10_050, baseline: 10_000, sampleSize: 10_050 } })
  };
  return { graph, effect, evidence };
}

test('only generates hypotheses that the evidence actually supports', () => {
  const { graph, effect } = buildCosmoskinGraph();
  const analysis = analyzeRootCause({ graph, effectEvidenceId: effect.id, at: NOW });
  const categories = analysis.hypotheses.map((item) => item.category);

  assert.deepEqual(categories.sort(), ['checkout', 'crm', 'pricing']);
  assert.ok(!categories.includes('seo'), 'organik stabilse SEO hipotezi hiç üretilmemeli');
  assert.ok(!categories.includes('traffic'), 'trafik stabilse talep hipotezi hiç üretilmemeli');
  assert.ok(analysis.hypotheses.every((item, index, list) => index === 0 || list[index - 1].confidence.score >= item.confidence.score));
});

test('ranks one reliable measurement above two low-reliability observations', () => {
  const { graph, effect } = buildCosmoskinGraph();
  const analysis = analyzeRootCause({ graph, effectEvidenceId: effect.id, at: NOW });
  const crm = analysis.hypotheses.find((item) => item.category === 'crm');
  const pricing = analysis.hypotheses.find((item) => item.category === 'pricing');

  // CRM'in tek kanıtı var ama ölçülmüş (brevo 0.88) ve n=640.
  // Fiyatın iki kanıtı var ama ikisi de kazınmış gözlem (market_observation 0.60).
  assert.ok(crm.confidence.components.quality > pricing.confidence.components.quality);
  assert.ok(pricing.confidence.components.quantity > crm.confidence.components.quantity);
  assert.ok(crm.confidence.score > pricing.confidence.score, 'kanıt adedi tek başına güvenilirliği yenemez');
  assert.equal(analysis.summary.decisive, false, 'aradaki fark eşiğin altındaysa tek kök neden ilan edilmez');
});

test('flips the ranking when the pricing hypothesis gains a measured signal', () => {
  const { graph, effect } = buildCosmoskinGraph();
  graph.addEvidence({
    source: 'shopify', kind: 'metric', label: 'Fiyat farkı rakip lehine açıldı',
    subject: PRODUCT, period: PERIOD, observedAt: '2026-06-30T00:00:00.000Z',
    metric: { name: 'price_gap_percent', value: -22, baseline: -4, sampleSize: 900 }
  });
  const analysis = analyzeRootCause({ graph, effectEvidenceId: effect.id, at: NOW });
  assert.equal(analysis.hypotheses[0].category, 'pricing');
  assert.equal(analysis.hypotheses[0].supportingEvidence.length, 3);
});

test('penalizes the checkout hypothesis because a healthy payment metric contradicts it', () => {
  const { graph, effect, evidence } = buildCosmoskinGraph();
  const analysis = analyzeRootCause({ graph, effectEvidenceId: effect.id, at: NOW });
  const checkout = analysis.hypotheses.find((item) => item.category === 'checkout');

  assert.equal(checkout.supportingEvidence.length, 1);
  assert.equal(checkout.contradictingEvidence.length, 1);
  assert.equal(checkout.contradictingEvidence[0].id, evidence.paymentHealth.id);
  assert.ok(checkout.confidence.contradiction.ratio > 0.4);
  assert.ok(checkout.confidence.score < analysis.hypotheses[0].confidence.score);
});

test('reports an explainable breakdown for every ranked hypothesis', () => {
  const { graph, effect } = buildCosmoskinGraph();
  const analysis = analyzeRootCause({ graph, effectEvidenceId: effect.id, at: NOW });
  for (const hypothesis of analysis.hypotheses) {
    assert.ok(hypothesis.confidence.explanation.components.length > 0);
    assert.ok(hypothesis.confidence.explanation.statements.length === 3);
    assert.ok(hypothesis.supportingEvidence.every((item) => item.weight > 0 && item.source));
    assert.ok(['proposed', 'investigating', 'supported', 'refuted', 'inconclusive', 'accepted'].includes(hypothesis.status));
  }
});

test('does not declare a decisive root cause when the top two hypotheses are close', () => {
  const graph = new EvidenceGraph({ caseId: 'DC-TIE' });
  const effect = graph.addEvidence({ source: 'shopify', kind: 'metric', label: 'Gelir düşüşü', subject: PRODUCT, period: PERIOD, metric: { name: 'orders', value: 100, baseline: 200, sampleSize: 100 } });
  graph.addEvidence({ source: 'market_observation', kind: 'metric', label: 'Rakip ucuz', subject: PRODUCT, dimensions: { seller: 'A' }, period: PERIOD, metric: { name: 'competitor_effective_price', value: 700, baseline: 900 } });
  graph.addEvidence({ source: 'brevo', kind: 'metric', label: 'Retention düştü', subject: PRODUCT, period: PERIOD, metric: { name: 'repeat_purchase_rate', value: 0.11, baseline: 0.19 } });

  const analysis = analyzeRootCause({ graph, effectEvidenceId: effect.id, at: NOW });
  assert.equal(analysis.hypotheses.length, 2);
  assert.ok(analysis.summary.margin < 0.15);
  assert.equal(analysis.summary.decisive, false);
  assert.match(analysis.summary.verdict, /birbirine yakın/);
});

test('applies explicit contradiction edges to every hypothesis', () => {
  const { graph, effect, evidence } = buildCosmoskinGraph();
  graph.addRelation({ from: effect.id, to: evidence.traffic.id, type: 'contradicts', weight: 0.9, rationale: 'Trafik sabitken düşüş yalnızca dış baskıyla açıklanamaz.' });
  const analysis = analyzeRootCause({ graph, effectEvidenceId: effect.id, at: NOW });
  assert.ok(analysis.hypotheses.every((item) => item.contradictingEvidence.some((node) => node.id === evidence.traffic.id)));
  assert.ok(analysis.summary.totalContradictions >= analysis.hypotheses.length);
});

test('infers the effect from the largest weighted degradation when none is given', () => {
  const { graph, effect } = buildCosmoskinGraph();
  const analysis = analyzeRootCause({ graph, at: NOW });
  assert.equal(analysis.effect.id, effect.id);
});

test('uses historical outcome patterns when they are available', () => {
  const { graph, effect } = buildCosmoskinGraph();
  const neutral = analyzeRootCause({ graph, effectEvidenceId: effect.id, at: NOW });
  const learned = analyzeRootCause({ graph, effectEvidenceId: effect.id, historicalPatterns: { pricing: 0.95 }, at: NOW });

  const before = neutral.hypotheses.find((item) => item.category === 'pricing').confidence;
  const after = learned.hypotheses.find((item) => item.category === 'pricing').confidence;
  assert.equal(before.components.historical, 0.5);
  assert.equal(after.components.historical, 0.95);
  assert.ok(after.score > before.score);
});

test('renders a readable root cause report', () => {
  const { graph, effect } = buildCosmoskinGraph();
  const report = renderRootCauseReport(analyzeRootCause({ graph, effectEvidenceId: effect.id, at: NOW }));
  assert.match(report, /ROOT CAUSE REPORT/);
  assert.match(report, /Rakip fiyat baskısı — %\d+/);
  assert.match(report, /Değişim: orders -36\.84%/);
  assert.match(report, /\s{3}[+−] /);
});

test('generates no hypothesis when the graph holds no causal evidence', () => {
  const graph = new EvidenceGraph({ caseId: 'DC-EMPTY' });
  const effect = graph.addEvidence({ source: 'shopify', kind: 'metric', label: 'Düşüş', period: PERIOD, metric: { name: 'orders', value: 100, baseline: 200 } });
  assert.equal(generateHypotheses({ graph, effect }).length, 0);

  const analysis = analyzeRootCause({ graph, effectEvidenceId: effect.id, at: NOW });
  assert.equal(analysis.hypotheses.length, 0);
  assert.equal(analysis.summary.inconclusive, true);
  assert.match(analysis.summary.verdict, /Yeterli kanıt bulunmadığı/);
});

test('requires an effect to analyze', () => {
  assert.throws(() => analyzeRootCause({ graph: new EvidenceGraph() }), /requires an effect evidence node/);
  assert.throws(() => analyzeRootCause({}), /Evidence graph is required/);
});
