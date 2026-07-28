import test from 'node:test';
import assert from 'node:assert/strict';
import { EvidenceGraph, assessQuality, evidenceWeight, normalizeEvidence } from '../src/intelligence/evidence-graph.mjs';
import { buildCaseEvidenceGraph, fromAuditFindings, fromMarketAnalysis, fromRuntimeEvidence } from '../src/intelligence/evidence-adapters.mjs';
import { freshnessFactor, getSourceProfile } from '../src/intelligence/source-registry.mjs';
import { analyzeProductMarket } from '../src/market-intelligence-engine.mjs';

const NOW = new Date('2026-06-10T12:00:00.000Z');

test('assigns source reliability instead of treating every observation equally', () => {
  const graph = new EvidenceGraph({ caseId: 'DC-1' });
  const order = graph.addEvidence({ source: 'shopify', kind: 'metric', label: 'Sipariş adedi', observedAt: NOW, metric: { name: 'orders', value: 120, baseline: 190, sampleSize: 120 } });
  const scraped = graph.addEvidence({ source: 'market_observation', kind: 'metric', label: 'Rakip fiyatı', observedAt: NOW, metric: { name: 'competitor_price', value: 780 } });

  assert.equal(order.class, 'business');
  assert.equal(scraped.class, 'external');
  assert.ok(order.reliability > scraped.reliability, 'system-of-record kanıtı kazınmış gözlemden güvenilir olmalı');
  assert.ok(evidenceWeight(order, NOW) > evidenceWeight(scraped, NOW));
});

test('flags unregistered sources instead of silently trusting them', () => {
  const graph = new EvidenceGraph();
  graph.addEvidence({ source: 'random_blog', kind: 'observation', label: 'Blog iddiası', observedAt: NOW });
  const stats = graph.stats({ at: NOW });
  assert.deepEqual(stats.unregisteredSources, ['random_blog']);
  assert.ok(getSourceProfile('random_blog').reliability < 0.4);
});

test('deduplicates the same metric collected twice for the same period', () => {
  const graph = new EvidenceGraph({ caseId: 'DC-2' });
  const period = { start: '2026-06-01T00:00:00.000Z', end: '2026-06-30T00:00:00.000Z' };
  const first = graph.addEvidence({ source: 'ga4', kind: 'metric', label: 'Dönüşüm', period, observedAt: '2026-06-30T10:00:00.000Z', metric: { name: 'conversion_rate', value: 0.021, baseline: 0.03, sampleSize: 4_200 } });
  const second = graph.addEvidence({ source: 'ga4', kind: 'metric', label: 'Dönüşüm (yeniden çekildi)', period, observedAt: '2026-07-01T10:00:00.000Z', metric: { name: 'conversion_rate', value: 0.021, baseline: 0.03, sampleSize: 4_200 } });

  assert.equal(first.id, second.id);
  assert.equal(graph.listEvidence().length, 1);
  assert.equal(graph.getEvidence(first.id).observedAt, '2026-07-01T10:00:00.000Z', 'daha yeni gözlem kazanmalı');
});

test('keeps period-free observations separate', () => {
  const graph = new EvidenceGraph();
  graph.addEvidence({ source: 'browser', kind: 'observation', label: 'PDP kontrolü', observedAt: '2026-06-01T09:00:00.000Z' });
  graph.addEvidence({ source: 'browser', kind: 'observation', label: 'PDP kontrolü', observedAt: '2026-06-02T09:00:00.000Z' });
  assert.equal(graph.listEvidence().length, 2);
});

test('computes derived metric fields and impact from the observed change', () => {
  const node = normalizeEvidence({ source: 'shopify', kind: 'metric', label: 'Gelir', observedAt: NOW, metric: { name: 'revenue', value: 60_000, baseline: 100_000, unit: 'TRY' } });
  assert.equal(node.metric.delta, -40_000);
  assert.equal(node.metric.deltaPercent, -40);
  assert.equal(node.impact, 0.8);
});

test('does not confuse a missing baseline with a baseline of zero', () => {
  const missing = normalizeEvidence({ source: 'shopify', kind: 'metric', label: 'Taban yok', observedAt: NOW, metric: { name: 'orders', value: 120, baseline: null } });
  const zero = normalizeEvidence({ source: 'shopify', kind: 'metric', label: 'Taban sıfır', observedAt: NOW, metric: { name: 'orders', value: 120, baseline: 0 } });

  assert.equal(missing.metric.baseline, null);
  assert.equal(missing.metric.delta, null, 'taban yokken delta değerin kendisi olmamalı');
  assert.equal(missing.metric.deltaPercent, null);
  assert.equal(zero.metric.baseline, 0);
  assert.equal(zero.metric.delta, 120);
  assert.equal(zero.metric.deltaPercent, null, 'sıfıra bölme yapılmaz');
  assert.ok(zero.quality > missing.quality, 'gerçek bir taban kaliteyi artırır, eksik taban artırmaz');
});

test('scores observation quality independently of source reliability', () => {
  const rich = assessQuality({ kind: 'metric', metric: { name: 'sessions', value: 900, baseline: 1_200, sampleSize: 900 }, period: { start: 'a', end: 'b' }, status: 'observed', data: {} });
  const thin = assessQuality({ kind: 'metric', metric: { name: 'sessions', value: 3, sampleSize: 3 }, period: null, status: 'observed', data: null });
  const blocked = assessQuality({ kind: 'observation', status: 'blocked' });
  assert.ok(rich > thin, 'örneklemi ve karşılaştırması olan gözlem daha kaliteli');
  assert.equal(blocked, 0.1);
});

test('decays a point-in-time observation using the source half-life', () => {
  const node = normalizeEvidence({ source: 'market_observation', kind: 'metric', label: 'Rakip fiyat', observedAt: NOW, metric: { name: 'competitor_price', value: 780 } });
  const halfLife = new Date(NOW.getTime() + 72 * 3_600_000);
  assert.ok(evidenceWeight(node, halfLife) < evidenceWeight(node, NOW));
  assert.ok(Math.abs(freshnessFactor('market_observation', NOW, halfLife) - 0.5) < 0.001, 'yarılanma süresinde katsayı 0.5 olmalı');
});

test('does not stale-decay evidence whose period is closed', () => {
  const period = { start: '2026-06-01T00:00:00.000Z', end: '2026-06-30T00:00:00.000Z' };
  const closed = normalizeEvidence({ source: 'shopify', kind: 'metric', label: 'Haziran siparişleri', period, observedAt: '2026-06-30T00:00:00.000Z', metric: { name: 'orders', value: 120, baseline: 190, sampleSize: 120 } });
  const snapshot = normalizeEvidence({ source: 'shopify', kind: 'metric', label: 'Anlık sipariş sayacı', observedAt: '2026-06-30T00:00:00.000Z', metric: { name: 'orders', value: 120, baseline: 190, sampleSize: 120 } });
  const muchLater = new Date('2026-09-30T00:00:00.000Z');

  assert.equal(evidenceWeight(closed, muchLater), evidenceWeight(closed, new Date('2026-07-01T00:00:00.000Z')), 'kapalı dönem tarihsel bir olgudur, bayatlamaz');
  assert.ok(evidenceWeight(snapshot, muchLater) < evidenceWeight(closed, muchLater));
});

test('separates supporting and contradicting evidence for a claim', () => {
  const graph = new EvidenceGraph({ caseId: 'DC-3' });
  const drop = graph.addEvidence({ source: 'shopify', kind: 'metric', label: 'Satış düşüşü', observedAt: NOW, metric: { name: 'orders', value: 120, baseline: 190, sampleSize: 120 } });
  const competitor = graph.addEvidence({ source: 'market_observation', kind: 'finding', label: 'Rakip %22 daha ucuz', observedAt: NOW, status: 'failed' });
  const campaign = graph.addEvidence({ source: 'meta_ads', kind: 'observation', label: 'Rakip kampanyası aktif', observedAt: NOW });
  const stableTraffic = graph.addEvidence({ source: 'ga4', kind: 'metric', label: 'Trafik stabil', observedAt: NOW, metric: { name: 'sessions', value: 10_050, baseline: 10_000, sampleSize: 10_050 } });

  graph.addRelation({ from: drop.id, to: competitor.id, type: 'supports', weight: 0.9 });
  graph.addRelation({ from: drop.id, to: campaign.id, type: 'supports', weight: 0.6 });
  graph.addRelation({ from: drop.id, to: stableTraffic.id, type: 'contradicts', weight: 0.8, rationale: 'Trafik sabitken düşüş fiyat dışı bir sebebe de işaret edebilir.' });

  const balance = graph.supportBalance(drop.id, { at: NOW });
  assert.equal(balance.supporting.length, 2);
  assert.equal(balance.contradicting.length, 1);
  assert.ok(balance.supportWeight > 0);
  assert.ok(balance.contradictionWeight > 0);
  assert.equal(balance.net, Number((balance.supportWeight - balance.contradictionWeight).toFixed(4)));
  assert.equal(graph.stats({ at: NOW }).contradictions, 1);
});

test('rejects relations to unknown or self nodes', () => {
  const graph = new EvidenceGraph();
  const node = graph.addEvidence({ source: 'ga4', kind: 'observation', label: 'Test', observedAt: NOW });
  assert.throws(() => graph.addRelation({ from: node.id, to: 'EVD-MISSING', type: 'supports' }), /Unknown evidence node/);
  assert.throws(() => graph.addRelation({ from: node.id, to: node.id, type: 'supports' }), /cannot relate to itself/);
  assert.throws(() => graph.addRelation({ from: node.id, to: node.id, type: 'causes' }), /Unsupported relation type/);
});

test('queries evidence by class, subject and time window', () => {
  const graph = new EvidenceGraph({ projectId: 'PRJ-1' });
  graph.addEvidence({ source: 'ga4', kind: 'metric', label: 'Mayıs', subject: { type: 'product', id: 'torriden-serum' }, observedAt: '2026-05-01T00:00:00.000Z', metric: { name: 'sessions', value: 900 } });
  graph.addEvidence({ source: 'ga4', kind: 'metric', label: 'Haziran', subject: { type: 'product', id: 'torriden-serum' }, observedAt: '2026-06-01T00:00:00.000Z', metric: { name: 'sessions', value: 700 } });
  graph.addEvidence({ source: 'repository_audit', kind: 'finding', label: 'CSP eksik', observedAt: '2026-06-01T00:00:00.000Z', status: 'failed' });

  assert.equal(graph.query({ evidenceClass: 'business' }).length, 2);
  assert.equal(graph.query({ subjectId: 'torriden-serum', since: '2026-05-15T00:00:00.000Z' }).length, 1);
  assert.equal(graph.query({ evidenceClass: 'technical' })[0].source, 'repository_audit');
  assert.equal(graph.query({ minReliability: 0.9 }).length, 1);
});

test('expands a subgraph around a seed node for Glass Box rendering', () => {
  const graph = new EvidenceGraph();
  const root = graph.addEvidence({ source: 'shopify', kind: 'metric', label: 'Gelir düşüşü', observedAt: NOW, metric: { name: 'revenue', value: 60_000, baseline: 100_000 } });
  const near = graph.addEvidence({ source: 'ga4', kind: 'metric', label: 'Dönüşüm düşüşü', observedAt: NOW, metric: { name: 'cvr', value: 0.02, baseline: 0.03 } });
  const far = graph.addEvidence({ source: 'meta_ads', kind: 'observation', label: 'Creative fatigue', observedAt: NOW });
  graph.addRelation({ from: root.id, to: near.id, type: 'supports' });
  graph.addRelation({ from: near.id, to: far.id, type: 'correlates' });

  assert.equal(graph.subgraph([root.id], { depth: 1 }).nodes.length, 2);
  const deep = graph.subgraph([root.id], { depth: 2 });
  assert.equal(deep.nodes.length, 3);
  assert.equal(deep.relations.length, 2);
});

test('round-trips through JSON without losing relations', () => {
  const graph = new EvidenceGraph({ caseId: 'DC-4', projectId: 'PRJ-4' });
  const a = graph.addEvidence({ source: 'ga4', kind: 'metric', label: 'A', observedAt: NOW, metric: { name: 'sessions', value: 10 } });
  const b = graph.addEvidence({ source: 'shopify', kind: 'metric', label: 'B', observedAt: NOW, metric: { name: 'orders', value: 2 } });
  graph.addRelation({ from: a.id, to: b.id, type: 'correlates', weight: 0.7 });

  const restored = EvidenceGraph.fromJSON(JSON.parse(JSON.stringify(graph.toJSON())));
  assert.equal(restored.caseId, 'DC-4');
  assert.equal(restored.listEvidence().length, 2);
  assert.equal(restored.neighbors(a.id, { direction: 'out' })[0].node.id, b.id);
});

test('adapts existing Agent Runtime evidence without changing the runtime', () => {
  const runtimeEvidence = [
    { id: 'EVD-1', type: 'ga4', status: 'passed', agent: 'analytics', message: 'GA4 raporu alındı · 30 satır.', data: { rowCount: 30 }, observedAt: NOW.toISOString() },
    { id: 'EVD-2', type: 'crm', status: 'missing', agent: 'crm', message: 'CRM connector unavailable', data: null, observedAt: NOW.toISOString() },
    { id: 'EVD-3', type: 'diff', status: 'passed', agent: 'verifier', message: '4 dosya değişikliği tespit edildi.', data: { files: [] }, observedAt: NOW.toISOString() }
  ];
  const nodes = fromRuntimeEvidence(runtimeEvidence, { caseId: 'DC-5', executionId: 'EXE-1' });
  const graph = new EvidenceGraph({ caseId: 'DC-5' });
  const added = graph.addEvidenceBatch(nodes);

  assert.deepEqual(added.map((item) => item.source), ['ga4', 'crm_readonly', 'diff']);
  assert.deepEqual(added.map((item) => item.class), ['business', 'business', 'technical']);
  const missing = added[1];
  assert.equal(missing.quality, 0.1, 'eksik connector kanıtı düşük kalite almalı');
  assert.ok(evidenceWeight(missing, NOW) < evidenceWeight(added[0], NOW));
  assert.equal(added[0].provenance.executionId, 'EXE-1');
});

test('adapts audit findings into weighted technical evidence', () => {
  const nodes = fromAuditFindings({
    generatedAt: NOW.toISOString(),
    findings: [
      { id: 'a', code: 'SECRET_PATTERN', severity: 'critical', status: 'open', message: 'Potential secret token pattern found.', file: 'src/config.js', line: 12 },
      { id: 'b', code: 'CONSOLE_LOG', severity: 'low', status: 'open', message: 'console.log found in source.', file: 'src/app.js', line: 4 },
      { id: 'c', code: 'FIXED', severity: 'high', status: 'resolved', message: 'already fixed', file: 'src/x.js' }
    ]
  }, { caseId: 'DC-6' });

  assert.equal(nodes.length, 2, 'çözülmüş bulgular kanıt olarak taşınmaz');
  assert.equal(nodes[0].impact, 1);
  assert.equal(nodes[1].impact, 0.2);
  assert.equal(nodes[0].subject.id, 'src/config.js');
});

test('builds a case graph from real market intelligence output', () => {
  const analysis = analyzeProductMarket({
    id: 'torriden-serum',
    name: 'Torriden Serum',
    ownPrice: 900,
    ownShippingCost: 0,
    observedAt: NOW.toISOString(),
    offers: [
      { seller: 'RakipA', price: 700, shippingCost: 0, referencePrice: 1_400, previousPrice: 690, historicalMaxPrice: 950, observedAt: NOW.toISOString() },
      { seller: 'RakipB', price: 850, shippingCost: 60, observedAt: NOW.toISOString() }
    ]
  });

  const graph = buildCaseEvidenceGraph({ caseId: 'DC-7', projectId: 'PRJ-7', marketAnalysis: analysis });
  const external = graph.query({ evidenceClass: 'external' });
  const anomalies = external.filter((node) => node.kind === 'finding');

  assert.ok(anomalies.length > 0, 'market engine anomali üretmeli');
  assert.equal(graph.query({ source: 'market_observation', kind: 'metric' }).length, 2);
  assert.equal(graph.query({ source: 'shopify' })[0].metric.name, 'own_effective_price');

  const derived = graph.neighbors(anomalies[0].id, { types: ['derived_from'], direction: 'out' });
  assert.ok(derived.length > 0, 'anomali hangi gözlemden türediğini taşımalı');
  assert.equal(derived[0].node.data.seller, anomalies[0].data.seller);
});

test('composes technical, business and external evidence in one case graph', () => {
  const graph = buildCaseEvidenceGraph({
    caseId: 'DC-8',
    projectId: 'PRJ-8',
    runtimeEvidence: [{ type: 'ga4', status: 'passed', agent: 'analytics', message: 'GA4', data: { rowCount: 12 }, observedAt: NOW.toISOString() }],
    auditReport: { generatedAt: NOW.toISOString(), findings: [{ code: 'CSP_NOT_DETECTED', severity: 'high', status: 'open', message: 'CSP missing', file: 'index.html' }] },
    marketAnalysis: fromMarketAnalysisFixture()
  });
  const stats = graph.stats({ at: NOW });
  assert.equal(stats.byClass.business, 2, 'GA4 runtime kanıtı + kendi fiyat kanıtımız');
  assert.equal(stats.byClass.technical, 1);
  assert.ok(stats.byClass.external >= 1);
  assert.equal(stats.evidence, graph.listEvidence().length);
});

function fromMarketAnalysisFixture() {
  return analyzeProductMarket({ id: 'p1', name: 'Ürün', ownPrice: 500, observedAt: NOW.toISOString(), offers: [{ seller: 'X', price: 400, observedAt: NOW.toISOString() }] });
}

test('fromMarketAnalysis returns nodes for an empty analysis without throwing', () => {
  const { nodes } = fromMarketAnalysis({}, {});
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].metric.name, 'own_effective_price');
});
