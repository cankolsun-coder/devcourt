import { sha256 } from '../hash.mjs';
import { clamp01 } from './contracts.mjs';

/**
 * Hipotez kütüphanesi — v0.9.2 Root Cause Engine.
 *
 * Hipotezler AI tarafından uydurulmaz; kanıt grafındaki sinyallerden
 * deterministik olarak TÜRETİLİR. Her kategori üç şeyi tanımlar:
 *
 *  - hangi kaynaklar/metrikler o kategoriye ait sayılır,
 *  - o kategorinin nedensel penceresi ne kadardır (fiyat saatler, SEO haftalar),
 *  - hangi metrik yönü bozulma, hangisi sağlık sinyalidir.
 *
 * Sağlık sinyali kritik: "checkout başarı oranı normal" bulgusu, checkout
 * hipotezini DESTEKLEMEZ — onu ÇÜRÜTÜR. Sistemin çelişki üretebilmesinin
 * mekanizması budur.
 */
export const HYPOTHESIS_CATEGORIES = Object.freeze([
  category('pricing', 'Rakip fiyat baskısı', 24, {
    sources: ['market_observation', 'competitor_page'],
    metrics: ['competitor_effective_price', 'price_gap_percent', 'own_effective_price'],
    codes: ['inflated_reference_price', 'discount_framing', 'reference_price_jump']
  }),
  category('marketing', 'Kampanya ve reklam performansı', 168, {
    sources: ['google_ads', 'meta_ads', 'marketing_readonly'],
    metrics: ['roas', 'ctr', 'cpc', 'spend', 'impressions_paid', 'creative_fatigue']
  }),
  category('crm', 'Müşteri elde tutma ve yaşam döngüsü', 336, {
    sources: ['brevo', 'crm_readonly'],
    metrics: ['repeat_purchase_rate', 'retention_rate', 'email_open_rate', 'churn_rate', 'reactivation_rate']
  }),
  category('checkout', 'Ödeme ve checkout sürtünmesi', 12, {
    sources: ['iyzico'],
    metrics: ['payment_success_rate', 'checkout_completion_rate', 'failed_transactions', 'refund_rate']
  }),
  category('seo', 'Organik görünürlük kaybı', 1_008, {
    sources: ['search_console'],
    metrics: ['organic_clicks', 'impressions', 'average_position', 'indexed_pages']
  }),
  category('inventory', 'Stok ve tedarik', 24, {
    sources: ['shopify'],
    metrics: ['stock_level', 'out_of_stock_days', 'fulfilment_delay_days']
  }),
  category('technical', 'Teknik regresyon', 12, {
    sources: ['repository_audit', 'commerce_audit', 'error_log', 'diff', 'verification', 'browser'],
    metrics: ['error_rate', 'lcp', 'inp', 'cls', 'page_load_ms']
  }),
  category('traffic', 'Trafik ve talep kaybı', 72, {
    sources: ['ga4'],
    metrics: ['sessions', 'new_users', 'product_views', 'add_to_cart_rate', 'bounce_rate']
  })
]);

/** Metrikte "yüksek iyidir" varsayılandır; buradakiler tersine çalışır. */
const LOWER_IS_BETTER = new Set([
  'average_position', 'bounce_rate', 'refund_rate', 'churn_rate', 'failed_transactions',
  'out_of_stock_days', 'fulfilment_delay_days', 'error_rate', 'cpc',
  'lcp', 'inp', 'cls', 'page_load_ms', 'creative_fatigue'
]);

/**
 * Bağlam metrikleri: kategoriyi belirlemeye yarar ama tek başına yön sinyali değildir.
 * Kendi fiyatımızın sabit olması, rakip baskısı hipotezini ne destekler ne çürütür —
 * anlamlı olan rakiple ARADAKİ farktır. `conversion_rate` ve `revenue` ise
 * genellikle AÇIKLANAN sonuçtur; kendi kendisinin sebebi sayılmamalıdır.
 *
 * `stock_level` de buradadır: stok SEVİYESİ bir durum bilgisidir, bozulma
 * sinyali değil. 210'dan 180'e inmek normal devir hızıdır. Stoktan kaynaklanan
 * satış kaybının sinyali `out_of_stock_days` ve `fulfilment_delay_days`'dir.
 */
const CONTEXT_METRICS = new Set(['own_effective_price', 'conversion_rate', 'revenue', 'stock_level']);

/** Bu eşiğin altındaki hareket gürültü sayılır ve bozulma kabul edilmez. */
export const SIGNAL_THRESHOLD_PERCENT = 5;

const CATEGORY_BY_ID = new Map(HYPOTHESIS_CATEGORIES.map((item) => [item.id, item]));

export function getHypothesisCategory(id) {
  return CATEGORY_BY_ID.get(id) ?? null;
}

/**
 * Bir kanıtın hangi kategoriye ait olduğunu belirler.
 * Önce metrik adı, sonra bulgu kodu, en son kaynak üzerinden eşleşir —
 * metrik adı en spesifik sinyaldir.
 */
export function categorizeEvidence(node) {
  if (!node) return null;
  const metricName = node.metric?.name ?? null;
  if (metricName) {
    const byMetric = HYPOTHESIS_CATEGORIES.find((item) => item.metrics.includes(metricName));
    if (byMetric) return byMetric.id;
  }
  const code = node.data?.type ?? node.data?.code ?? null;
  if (code) {
    const byCode = HYPOTHESIS_CATEGORIES.find((item) => item.codes.includes(code));
    if (byCode) return byCode.id;
  }
  return HYPOTHESIS_CATEGORIES.find((item) => item.sources.includes(node.source))?.id ?? null;
}

/**
 * Kanıtın hipotezle ilişkisi: destekler mi, çürütür mü, yoksa nötr mü?
 *
 *  - Bulgular (`finding`) her zaman kendi kategorisini destekler.
 *  - Karşılaştırma tabanı olan metrikler yönlerine göre değerlendirilir:
 *    bozulma varsa destekler, sağlıklıysa çürütür, eşik altındaysa nötr.
 *  - Tabanı olmayan metrikler ve serbest gözlemler zayıf destek sayılır.
 */
export function classifyEvidenceStance(node, { thresholdPercent = SIGNAL_THRESHOLD_PERCENT } = {}) {
  if (!node) return 'neutral';
  if (CONTEXT_METRICS.has(node.metric?.name)) return 'neutral';
  if (node.kind === 'finding') return 'supports';
  const deltaPercent = node.metric?.deltaPercent;
  if (deltaPercent === null || deltaPercent === undefined) return 'supports';
  const degradationDirection = LOWER_IS_BETTER.has(node.metric.name) ? 1 : -1;
  return deltaPercent * degradationDirection > thresholdPercent ? 'supports' : 'contradicts';
}

export function createHypothesis({ caseId = null, category, statement = null, subject = null, effectEvidenceId = null, supporting = [], contradicting = [], causalWindowHours = null } = {}) {
  const definition = getHypothesisCategory(category);
  if (!definition) throw new TypeError(`Unknown hypothesis category: ${category}`);
  const supportingIds = unique(supporting);
  const contradictingIds = unique(contradicting);
  return {
    id: `HYP-${sha256({ caseId, category, effectEvidenceId, subject }).slice(0, 12).toUpperCase()}`,
    caseId,
    category,
    statement: statement ?? definition.label,
    subject,
    effectEvidenceId,
    causalWindowHours: causalWindowHours ?? definition.causalWindowHours,
    supporting: supportingIds,
    contradicting: contradictingIds,
    status: 'proposed',
    origin: 'deterministic_generator',
    createdAt: new Date().toISOString()
  };
}

/**
 * Kanıt grafından aday hipotezleri türetir.
 *
 * @param {object} params
 * @param {import('./evidence-graph.mjs').EvidenceGraph} params.graph
 * @param {object} params.effect - açıklanmaya çalışılan sonuç kanıtı
 */
export function generateHypotheses({ graph, effect, caseId = null, minimumEvidence = 1, thresholdPercent = SIGNAL_THRESHOLD_PERCENT } = {}) {
  if (!graph || !effect) return [];
  const buckets = new Map();

  for (const node of graph.listEvidence()) {
    if (node.id === effect.id) continue;
    const category = categorizeEvidence(node);
    if (!category) continue;
    const stance = classifyEvidenceStance(node, { thresholdPercent });
    if (stance === 'neutral') continue;
    const bucket = buckets.get(category) ?? { supporting: [], contradicting: [] };
    bucket[stance === 'supports' ? 'supporting' : 'contradicting'].push(node.id);
    buckets.set(category, bucket);
  }

  // Graf üzerinde açıkça kurulmuş `contradicts` kenarları her hipoteze uygulanır:
  // sonucu doğrudan çürüten bir kanıt, sebebi ne olursa olsun karşı kanıttır.
  const explicitContradictions = graph
    .neighbors(effect.id, { types: ['contradicts'] })
    .map((item) => item.node?.id)
    .filter(Boolean);

  return [...buckets.entries()]
    .filter(([, bucket]) => bucket.supporting.length >= minimumEvidence)
    .map(([category, bucket]) => createHypothesis({
      caseId,
      category,
      subject: effect.subject ?? null,
      effectEvidenceId: effect.id,
      supporting: bucket.supporting,
      contradicting: [...bucket.contradicting, ...explicitContradictions]
    }));
}

function category(id, label, causalWindowHours, { sources = [], metrics = [], codes = [] } = {}) {
  return Object.freeze({ id, label, causalWindowHours: Math.max(1, causalWindowHours), sources, metrics, codes });
}

function unique(values) {
  return [...new Set((Array.isArray(values) ? values : []).filter(Boolean))];
}

export function normalizeHistoricalPatterns(patterns) {
  if (!patterns || typeof patterns !== 'object') return {};
  return Object.fromEntries(Object.entries(patterns).map(([key, value]) => [key, clamp01(value)]));
}
