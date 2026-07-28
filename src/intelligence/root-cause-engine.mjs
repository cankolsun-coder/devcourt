import { INTELLIGENCE_MODEL_VERSION, round } from './contracts.mjs';
import { evidenceWeight } from './evidence-graph.mjs';
import { computeConfidence, expectedImpact, statusForConfidence } from './confidence.mjs';
import { generateHypotheses, getHypothesisCategory, normalizeHistoricalPatterns } from './hypothesis.mjs';

/**
 * Root Cause Engine — v0.9.2.
 *
 * Bir sonuç kanıtı (örneğin "Torriden Serum satışı 30 günde %37 düştü") verilir;
 * motor kanıt grafından aday hipotezleri türetir, her birini deterministik olarak
 * puanlar ve sıralar.
 *
 * Kurallar:
 *  - Hiçbir hipotez kanıtsız üretilmez.
 *  - Her skorun her bileşeni açıklanabilir (`confidence.explanation`).
 *  - Çelişen kanıt gizlenmez; raporun birinci sınıf parçasıdır.
 *  - Motor "cevap" değil, sıralanmış ve gerekçelendirilmiş bir hipotez listesi verir.
 */

/** Birinci ve ikinci hipotez arasındaki bu fark, sonucun ayırt edici sayılması için gerekir. */
export const DECISIVE_MARGIN = 0.15;

/** Bu skorun altında hiçbir hipotez varsa sonuç yetersiz kanıt olarak raporlanır. */
export const INCONCLUSIVE_THRESHOLD = 0.45;

export function analyzeRootCause({
  graph,
  effectEvidenceId = null,
  effect = null,
  caseId = null,
  hypotheses = null,
  historicalPatterns = {},
  weights = undefined,
  contradictionStrength = undefined,
  minimumEvidence = 1,
  at = new Date()
} = {}) {
  if (!graph) throw new Error('Evidence graph is required.');
  const target = effect ?? (effectEvidenceId ? graph.getEvidence(effectEvidenceId) : null) ?? inferEffect(graph, at);
  if (!target) throw new Error('Root cause analysis requires an effect evidence node.');

  const history = normalizeHistoricalPatterns(historicalPatterns);
  const candidates = hypotheses ?? generateHypotheses({ graph, effect: target, caseId: caseId ?? graph.caseId, minimumEvidence });

  const evaluated = candidates.map((hypothesis) => {
    const definition = getHypothesisCategory(hypothesis.category);
    const supporting = resolve(graph, hypothesis.supporting);
    const contradicting = resolve(graph, hypothesis.contradicting);
    const confidence = computeConfidence({
      supporting,
      contradicting,
      effect: target,
      historicalPattern: history[hypothesis.category] ?? null,
      causalWindowHours: hypothesis.causalWindowHours ?? definition?.causalWindowHours ?? null,
      weights,
      contradictionStrength,
      at
    });
    return {
      ...hypothesis,
      label: definition?.label ?? hypothesis.category,
      status: statusForConfidence(confidence.score, { supportingCount: supporting.length }),
      confidence,
      expectedImpact: expectedImpact(confidence, target),
      supportingEvidence: supporting.map((item) => summarize(item.node, at)),
      contradictingEvidence: contradicting.map((item) => summarize(item.node, at))
    };
  });

  const ranked = evaluated.sort((a, b) =>
    b.confidence.score - a.confidence.score ||
    b.confidence.evidence.supportWeight - a.confidence.evidence.supportWeight ||
    a.category.localeCompare(b.category));

  return {
    version: INTELLIGENCE_MODEL_VERSION,
    caseId: caseId ?? graph.caseId ?? null,
    projectId: graph.projectId ?? null,
    effect: summarize(target, at),
    hypotheses: ranked,
    summary: summarizeAnalysis(ranked, target),
    generatedAt: new Date(at).toISOString()
  };
}

/**
 * İşin sonucunu ölçen metrikler. Bir vakada hem "gelir düştü" hem "retention
 * düştü" varsa, açıklanması gereken SONUÇ gelirdir; retention onun sebebidir.
 * Bu ayrım yapılmazsa motor bir sebebi sonuç sanıp kendi kendini açıklamaya çalışır.
 */
const OUTCOME_METRICS = Object.freeze(['revenue', 'orders', 'gross_margin', 'conversion_rate', 'aov', 'units_sold']);

/**
 * Sonuç kanıtı verilmediğinde onu çıkarır. Otomasyon tetiklediğinde
 * ("gelir %20 düştü") sonuç kanıtı elde olur; manuel incelemede bu çıkarım
 * kullanıcının başlangıç noktasıdır.
 *
 * Önce iş sonucu metrikleri aranır; hiç yoksa en ağır bozulma sinyaline düşülür.
 */
function inferEffect(graph, at) {
  const degradations = graph.listEvidence()
    .filter((node) => node.kind === 'metric' && Number.isFinite(node.metric?.deltaPercent) && node.metric.deltaPercent < 0)
    .sort((a, b) => (b.impact * evidenceWeight(b, at)) - (a.impact * evidenceWeight(a, at)));
  return degradations.find((node) => OUTCOME_METRICS.includes(node.metric.name)) ?? degradations[0] ?? null;
}

function resolve(graph, ids = []) {
  return ids.map((id) => graph.getEvidence(id)).filter(Boolean).map((node) => ({ node, relationWeight: 1 }));
}

function summarize(node, at) {
  return {
    id: node.id,
    label: node.label,
    class: node.class,
    source: node.source,
    kind: node.kind,
    subject: node.subject,
    dimensions: node.dimensions,
    metric: node.metric,
    observedAt: node.observedAt,
    reliability: node.reliability,
    quality: node.quality,
    impact: node.impact,
    weight: evidenceWeight(node, at)
  };
}

function summarizeAnalysis(ranked, effect) {
  const top = ranked[0] ?? null;
  const runnerUp = ranked[1] ?? null;
  const margin = top && runnerUp ? round(top.confidence.score - runnerUp.confidence.score) : null;
  const decisive = Boolean(top && top.confidence.score >= INCONCLUSIVE_THRESHOLD && (margin === null || margin >= DECISIVE_MARGIN));
  return {
    hypothesisCount: ranked.length,
    leading: top ? { id: top.id, category: top.category, label: top.label, percent: top.confidence.percent } : null,
    margin,
    decisive,
    inconclusive: !top || top.confidence.score < INCONCLUSIVE_THRESHOLD,
    totalContradictions: ranked.reduce((sum, item) => sum + item.confidence.evidence.contradictingCount, 0),
    effectImpact: effect.impact,
    verdict: buildVerdictStatement(top, runnerUp, decisive)
  };
}

function buildVerdictStatement(top, runnerUp, decisive) {
  if (!top) return 'Yeterli kanıt bulunmadığı için kök neden hipotezi üretilemedi.';
  if (top.confidence.score < INCONCLUSIVE_THRESHOLD) {
    return `En güçlü hipotez "${top.label}" yalnızca %${top.confidence.percent} güvende; karar için ek kanıt toplanmalı.`;
  }
  if (!decisive && runnerUp) {
    return `"${top.label}" (%${top.confidence.percent}) ve "${runnerUp.label}" (%${runnerUp.confidence.percent}) birbirine yakın; tek bir kök neden ilan edilemez.`;
  }
  return `Kök neden olarak "${top.label}" öne çıkıyor (%${top.confidence.percent}).`;
}

/** FAZ 4 çıktısının okunabilir hâli. UI ve rapor katmanı bunu kullanır. */
export function renderRootCauseReport(analysis) {
  const lines = ['ROOT CAUSE REPORT', '', `Sonuç: ${analysis.effect.label}`];
  const metric = analysis.effect.metric;
  if (metric?.deltaPercent !== null && metric?.deltaPercent !== undefined) {
    lines.push(`Değişim: ${metric.name} ${metric.deltaPercent > 0 ? '+' : ''}${metric.deltaPercent}%`);
  }
  lines.push('', analysis.summary.verdict, '');
  analysis.hypotheses.forEach((hypothesis, order) => {
    lines.push(`${order + 1}. ${hypothesis.label} — %${hypothesis.confidence.percent} (${hypothesis.status})`);
    lines.push(`   Destekleyen: ${hypothesis.supportingEvidence.length} · Çelişen: ${hypothesis.contradictingEvidence.length}`);
    for (const item of hypothesis.supportingEvidence.slice(0, 3)) lines.push(`   + ${item.label}`);
    for (const item of hypothesis.contradictingEvidence.slice(0, 3)) lines.push(`   − ${item.label}`);
    lines.push('');
  });
  return lines.join('\n');
}
