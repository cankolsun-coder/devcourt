import { clamp01, round } from './contracts.mjs';
import { evidenceWeight, scoreTemporalCorrelation } from './evidence-graph.mjs';

/**
 * Confidence Calculator — v0.9.2 Root Cause Intelligence.
 *
 * DevCourt'ta güven skoru bir model tahmini DEĞİLDİR. Deterministik olarak
 * kanıttan hesaplanır ve her bileşeni ayrı ayrı açıklanabilir:
 *
 *   base  = w_quality·Quality + w_quantity·Quantity
 *         + w_temporal·Temporal + w_historical·Historical
 *   score = base × (1 − contradictionStrength × contradictionRatio)
 *
 * Çelişki ÇARPAN olarak uygulanır, çıkarma olarak değil: güçlü bir karşı kanıt
 * skoru ezebilmeli, ama skor asla negatife düşmemelidir.
 *
 * NOT — Business Impact bilinçli olarak bu formülün DIŞINDA tutuldu.
 * Etki, hipotezin DOĞRU olma olasılığını değiştirmez; sadece doğruysa ne kadar
 * önemli olduğunu söyler. İkisini karıştırmak, büyük ama kanıtsız hipotezleri
 * öne çıkarır. Bu yüzden sıralama ayrı bir çarpımla yapılır:
 *   expectedImpact = confidence × effect.impact
 * Etkiyi güvene geri katmak isterseniz `weights.impact` > 0 verin.
 */
export const DEFAULT_CONFIDENCE_WEIGHTS = Object.freeze({
  quality: 0.34,
  quantity: 0.22,
  temporal: 0.28,
  historical: 0.16,
  impact: 0
});

/** Çelişkinin skoru ne kadar ezebileceği. 1.0 = tam çelişki skoru sıfırlar. */
export const DEFAULT_CONTRADICTION_STRENGTH = 0.8;

/** Kanıt adedi doygunluk sabiti: 1 kanıt → 0.28, 3 → 0.63, 5 → 0.81, 8 → 0.93. */
export const QUANTITY_SATURATION = 3;

/** Geçmiş örüntü verisi yokken nötr kalınır — Outcome Engine (Sprint 5) burayı besleyecek. */
export const NEUTRAL_HISTORICAL_PATTERN = 0.5;

/**
 * @param {object} params
 * @param {Array<{node: object, relationWeight?: number}>} params.supporting
 * @param {Array<{node: object, relationWeight?: number}>} params.contradicting
 * @param {object|null} params.effect            - açıklanmaya çalışılan sonuç kanıtı
 * @param {number|null} params.historicalPattern - geçmiş başarı oranı (0..1)
 * @param {number|null} params.causalWindowHours - kategoriye özgü nedensel pencere
 */
export function computeConfidence({
  supporting = [],
  contradicting = [],
  effect = null,
  historicalPattern = null,
  causalWindowHours = null,
  weights = DEFAULT_CONFIDENCE_WEIGHTS,
  contradictionStrength = DEFAULT_CONTRADICTION_STRENGTH,
  at = new Date()
} = {}) {
  const support = normalizeSide(supporting, at);
  const counter = normalizeSide(contradicting, at);
  const resolvedWeights = normalizeWeights(weights);

  const quality = support.totalRelation ? round(support.weighted / support.totalRelation) : 0;
  const quantity = round(1 - Math.exp(-support.totalRelation / QUANTITY_SATURATION));
  const temporal = computeTemporal(support.items, effect, causalWindowHours);
  const historical = historicalPattern === null || historicalPattern === undefined ? NEUTRAL_HISTORICAL_PATTERN : clamp01(historicalPattern);
  const impact = effect ? clamp01(effect.impact) : 0;

  const components = { quality, quantity, temporal: temporal.score, historical, impact };
  const base = round(Object.entries(resolvedWeights).reduce((sum, [key, weight]) => sum + weight * components[key], 0));

  const totalWeight = support.weighted + counter.weighted;
  const contradictionRatio = totalWeight > 0 ? round(counter.weighted / totalWeight) : 0;
  const penalty = round(clamp01(contradictionStrength) * contradictionRatio);
  const score = clamp01(round(base * (1 - penalty)));

  return {
    score,
    percent: Math.round(score * 100),
    base,
    components,
    weights: resolvedWeights,
    temporalCoverage: temporal.coverage,
    evidence: {
      supportingCount: support.items.length,
      contradictingCount: counter.items.length,
      supportWeight: round(support.weighted),
      contradictionWeight: round(counter.weighted)
    },
    contradiction: { ratio: contradictionRatio, strength: clamp01(contradictionStrength), penalty },
    explanation: buildExplanation({ components, weights: resolvedWeights, support, counter, penalty, base, score, temporal }),
    computedAt: new Date(at).toISOString()
  };
}

/** Güven + etki → sıralama skoru. Kanıtsız ama büyük hipotezler öne çıkmasın diye ayrı tutulur. */
export function expectedImpact(confidence, effect) {
  return round(clamp01(confidence?.score ?? 0) * clamp01(effect?.impact ?? 0));
}

/** Skoru hipotez yaşam döngüsü durumuna çevirir (contracts.mjs · HYPOTHESIS_STATUSES). */
export function statusForConfidence(score, { supportingCount = 0 } = {}) {
  if (!supportingCount) return 'proposed';
  if (score >= 0.7) return 'supported';
  if (score <= 0.25) return 'refuted';
  if (score < 0.45) return 'inconclusive';
  return 'investigating';
}

function normalizeSide(entries, at) {
  const items = (Array.isArray(entries) ? entries : [])
    .map((entry) => {
      const node = entry?.node ?? entry;
      if (!node?.id) return null;
      const relationWeight = clamp01(entry?.relationWeight === undefined ? 1 : entry.relationWeight, 1);
      return { node, relationWeight, weight: round(evidenceWeight(node, at) * relationWeight) };
    })
    .filter(Boolean);
  return {
    items,
    weighted: items.reduce((sum, item) => sum + item.weight, 0),
    totalRelation: items.reduce((sum, item) => sum + item.relationWeight, 0)
  };
}

/**
 * Zamansal korelasyon, kanıt ağırlığıyla ağırlıklandırılmış ortalamadır.
 * Sonuç kanıtı verilmemişse nedensellik ölçülemez; skor nötr kalır ve
 * `coverage: 'unmeasured'` ile açıkça işaretlenir — sessizce 1 varsayılmaz.
 */
function computeTemporal(items, effect, causalWindowHours) {
  if (!effect || !items.length) return { score: NEUTRAL_HISTORICAL_PATTERN, coverage: 'unmeasured', scores: [] };
  let weighted = 0;
  let total = 0;
  const scores = [];
  for (const item of items) {
    const score = scoreTemporalCorrelation(item.node, effect, { windowHours: causalWindowHours });
    scores.push({ id: item.node.id, score });
    weighted += score * item.relationWeight;
    total += item.relationWeight;
  }
  return { score: total ? round(weighted / total) : 0, coverage: 'measured', scores };
}

function normalizeWeights(weights) {
  const merged = { ...DEFAULT_CONFIDENCE_WEIGHTS, ...(weights ?? {}) };
  const keys = Object.keys(DEFAULT_CONFIDENCE_WEIGHTS);
  const total = keys.reduce((sum, key) => sum + Math.max(0, Number(merged[key]) || 0), 0);
  if (total <= 0) return { ...DEFAULT_CONFIDENCE_WEIGHTS };
  return Object.fromEntries(keys.map((key) => [key, round(Math.max(0, Number(merged[key]) || 0) / total)]));
}

const COMPONENT_LABELS = Object.freeze({
  quality: 'Kanıt kalitesi',
  quantity: 'Kanıt adedi',
  temporal: 'Zamansal korelasyon',
  historical: 'Geçmiş örüntü',
  impact: 'İş etkisi'
});

/** FAZ 5 Explainable AI katmanı: her bileşenin skora katkısı satır satır açıklanır. */
function buildExplanation({ components, weights, support, counter, penalty, base, score, temporal }) {
  const lines = Object.entries(weights)
    .filter(([, weight]) => weight > 0)
    .map(([key, weight]) => ({
      component: key,
      label: COMPONENT_LABELS[key],
      value: components[key],
      weight,
      contribution: round(components[key] * weight),
      note: key === 'temporal' && temporal.coverage === 'unmeasured' ? 'Sonuç kanıtı verilmediği için ölçülemedi; nötr alındı.' : null
    }))
    .sort((a, b) => b.contribution - a.contribution);

  const statements = [
    `${support.items.length} destekleyici kanıt · toplam ağırlık ${round(support.weighted)}.`,
    counter.items.length
      ? `${counter.items.length} çelişen kanıt skoru %${Math.round(penalty * 100)} oranında düşürdü.`
      : 'Çelişen kanıt bulunmadı.',
    `Ham skor ${round(base)} → çelişki sonrası ${round(score)}.`
  ];
  return { components: lines, statements };
}
