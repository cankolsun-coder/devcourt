import { INTELLIGENCE_MODEL_VERSION, round } from './contracts.mjs';
import { evidenceWeight } from './evidence-graph.mjs';
import { fromMarketAnalysis } from './evidence-adapters.mjs';
import { analyzeRootCause } from './root-cause-engine.mjs';

/**
 * COSMOSKIN Product Intelligence — v0.9.2 Sprint 3.
 *
 * Business Twin'deki dönemlenmiş metriklerden bir ürün için kanıt grafı kurar,
 * kök neden analizini çalıştırır ve mevcut Case Engine'e beslenebilir bir
 * Product Case üretir.
 *
 * Akış:
 *   BusinessTwin → EvidenceGraph → Root Cause Engine → Product Case
 */

/** Ürünün iş sonucunu ölçen metrikler, tercih sırasına göre. */
const OUTCOME_PRIORITY = Object.freeze(['revenue', 'orders', 'units_sold', 'conversion_rate']);

export function analyzeProductPerformance({
  twin,
  productId,
  period,
  previousPeriod = null,
  marketAnalysis = null,
  historicalPatterns = {},
  caseId = null,
  effectMetric = null,
  at = new Date()
} = {}) {
  if (!twin) throw new Error('Business Twin is required.');
  if (!productId) throw new Error('productId is required.');

  const product = twin.getEntity('product', productId);
  const graph = twin.toEvidenceGraph({ period, previousPeriod, subjectId: productId, caseId });

  // Twin yalnızca metrik tutar. Pazar anomalileri bulgu (`finding`) niteliğindedir
  // ve zaman serisi değildir; doğrudan grafa eklenir.
  if (marketAnalysis) {
    const { nodes } = fromMarketAnalysis(marketAnalysis, { caseId, projectId: twin.projectId });
    graph.addEvidenceBatch(nodes.filter((node) => node.kind === 'finding').map((node) => ({ ...node, period })));
  }

  const effect = selectEffect(graph, productId, effectMetric, at);
  if (!effect) {
    return emptyReport({ twin, product, productId, period, previousPeriod, graph, at });
  }

  const analysis = analyzeRootCause({ graph, effect, caseId, historicalPatterns, at });
  const headline = collectHeadlineMetrics(graph, productId, at);

  return {
    version: INTELLIGENCE_MODEL_VERSION,
    kind: 'product_performance',
    projectId: twin.projectId,
    caseId,
    product: product ?? { type: 'product', id: productId, label: productId },
    period,
    previousPeriod,
    headline,
    rootCause: analysis,
    evidence: graph.stats({ at }),
    graph,
    generatedAt: new Date(at).toISOString()
  };
}

/**
 * Product Case: raporu mevcut Case Engine sözleşmesine çevirir.
 * Risk ve öncelik iş etkisinden türetilir; güven skoru vakanın üzerinde taşınır
 * ki Court ve insan onayı katmanı kanıtın gücünü görebilsin.
 */
export function toProductCase(report, { projectId = null, branch = null } = {}) {
  const leading = report.rootCause?.hypotheses?.[0] ?? null;
  const effect = report.rootCause?.effect ?? null;
  const impact = effect?.impact ?? 0;
  const deltaPercent = effect?.metric?.deltaPercent ?? null;

  return {
    id: report.caseId ?? `DC-PRD-${String(report.product.id).replace(/[^A-Za-z0-9]+/g, '-').toUpperCase().slice(0, 24)}`,
    projectId: projectId ?? report.projectId,
    branch,
    title: buildTitle(report.product, effect, deltaPercent),
    domain: 'commerce',
    risk: impact >= 0.7 ? 'high' : impact >= 0.4 ? 'medium' : 'low',
    priority: priorityFor(leading, impact),
    status: 'proposed',
    protectedDomain: true,
    summary: report.rootCause?.summary?.verdict ?? 'Kök neden analizi yapılamadı.',
    subject: { type: 'product', id: report.product.id, label: report.product.label ?? null },
    period: report.period,
    rootCause: leading ? {
      hypothesisId: leading.id,
      category: leading.category,
      label: leading.label,
      confidence: leading.confidence.percent,
      status: leading.status,
      decisive: report.rootCause.summary.decisive
    } : null,
    acceptanceCriteria: buildAcceptanceCriteria(report),
    evidenceSummary: report.evidence,
    createdAt: report.generatedAt
  };
}

/** Sonuç kanıtını seçer: açıkça istenen metrik, yoksa öncelik sırasına göre ilk bozulma. */
function selectEffect(graph, productId, effectMetric, at) {
  const candidates = graph.query({ subjectId: productId, kind: 'metric', at })
    .filter((node) => Number.isFinite(node.metric?.deltaPercent));
  if (effectMetric) return candidates.find((node) => node.metric.name === effectMetric) ?? null;
  const degraded = candidates.filter((node) => node.metric.deltaPercent < 0);
  for (const name of OUTCOME_PRIORITY) {
    const match = degraded.find((node) => node.metric.name === name);
    if (match) return match;
  }
  return degraded.sort((a, b) => (b.impact * evidenceWeight(b, at)) - (a.impact * evidenceWeight(a, at)))[0] ?? null;
}

/** Rapor başlığındaki metrik özeti: ürün için ölçülmüş her sonuç metriği. */
function collectHeadlineMetrics(graph, productId, at) {
  return graph.query({ subjectId: productId, kind: 'metric', at })
    .filter((node) => OUTCOME_PRIORITY.includes(node.metric?.name) && Number.isFinite(node.metric?.value))
    .map((node) => ({
      metric: node.metric.name,
      value: node.metric.value,
      baseline: node.metric.baseline,
      deltaPercent: node.metric.deltaPercent,
      unit: node.metric.unit,
      source: node.source
    }));
}

function emptyReport({ twin, product, productId, period, previousPeriod, graph, at }) {
  return {
    version: INTELLIGENCE_MODEL_VERSION,
    kind: 'product_performance',
    projectId: twin.projectId,
    caseId: null,
    product: product ?? { type: 'product', id: productId, label: productId },
    period,
    previousPeriod,
    headline: collectHeadlineMetrics(graph, productId, at),
    rootCause: {
      version: INTELLIGENCE_MODEL_VERSION,
      effect: null,
      hypotheses: [],
      summary: {
        hypothesisCount: 0,
        leading: null,
        margin: null,
        decisive: false,
        inconclusive: true,
        totalContradictions: 0,
        effectImpact: 0,
        verdict: 'Bu dönemde ürün için bozulma sinyali bulunmadı; kök neden analizi çalıştırılmadı.'
      }
    },
    evidence: graph.stats({ at }),
    graph,
    generatedAt: new Date(at).toISOString()
  };
}

function buildTitle(product, effect, deltaPercent) {
  const label = product.label ?? product.id;
  if (!effect) return `${label} · performans incelemesi`;
  const change = deltaPercent === null ? '' : ` · ${effect.metric.name} %${Math.abs(round(deltaPercent, 1))} ${deltaPercent < 0 ? 'düşüş' : 'artış'}`;
  return `${label}${change}`;
}

function priorityFor(leading, impact) {
  if (!leading) return 'P3';
  const expected = leading.expectedImpact ?? leading.confidence.score * impact;
  if (expected >= 0.5) return 'P1';
  if (expected >= 0.25) return 'P2';
  return 'P3';
}

/**
 * Kabul kriterleri kök nedenden türetilir. Kararsız analizde otomatik düzeltme
 * değil, ek kanıt toplama istenir — DevCourt kanıtsız aksiyon üretmez.
 */
function buildAcceptanceCriteria(report) {
  const summary = report.rootCause?.summary;
  const leading = report.rootCause?.hypotheses?.[0];
  if (!leading) return ['Ürün için bozulma sinyali doğrulanmalı.'];
  if (!summary.decisive) {
    return [
      `En güçlü iki hipotez ayrıştırılmalı: ${report.rootCause.hypotheses.slice(0, 2).map((item) => item.label).join(' / ')}.`,
      'Ayrıştırma için ek kanıt kaynağı bağlanmalı veya gözlem dönemi genişletilmeli.',
      'Kök neden ayrıştırılmadan otomatik aksiyon uygulanmamalı.'
    ];
  }
  return [
    `"${leading.label}" hipotezi %${leading.confidence.percent} güvenle kök neden kabul edildi.`,
    `${leading.supportingEvidence.length} destekleyici kanıt kayıt altında.`,
    leading.contradictingEvidence.length
      ? `${leading.contradictingEvidence.length} çelişen kanıt aksiyon öncesi değerlendirilmeli.`
      : 'Çelişen kanıt bulunmadı.',
    `Aksiyon sonrası ${report.rootCause.effect.metric.name} metriği aynı dönem uzunluğunda yeniden ölçülmeli.`
  ];
}
