import { assertEvidenceClass, assertMeasurementMode, clamp01 } from './contracts.mjs';

/**
 * Kaynak güvenilirlik katmanı.
 *
 * DevCourt'un temel kuralı: "Hiçbir AI sonucu kanıtsız kabul edilmeyecek."
 * Bunun ölçülebilir hâli, her kanıtın GELDİĞİ YERE göre farklı ağırlık
 * taşımasıdır. Shopify'dan okunan bir sipariş sayısı ile bir rakip sitesinden
 * kazınmış fiyat aynı ağırlıkta olamaz.
 *
 * reliability          — kaynağın yapısal güvenilirliği (0..1)
 * mode                 — ölçüm doğası (contracts.mjs · MEASUREMENT_MODES)
 * halfLifeHours        — ANLIK gözlemin tazeliğinin yarılanma süresi. Dönemi
 *                        kapanmış kanıta uygulanmaz (evidence-graph.mjs ·
 *                        evidenceWeight): kapalı bir olgu bayatlamaz.
 * volatile             — kaynak sık değişiyorsa true (tekrar gözlem gerekir)
 */
const SOURCES = Object.freeze({
  // ---- technical: kod, repo, çalışma zamanı --------------------------------
  repository_audit:   source('technical', 0.97, 'measured', 720),
  commerce_audit:     source('technical', 0.95, 'measured', 720),
  diff:               source('technical', 0.99, 'measured', 8_760),
  verification:       source('technical', 0.96, 'measured', 168),
  error_log:          source('technical', 0.90, 'measured', 72, true),
  git:                source('technical', 0.99, 'measured', 8_760),

  // ---- business: kendi sistem-of-record'larımız ----------------------------
  shopify:            source('business', 0.95, 'measured', 24, true),
  iyzico:             source('business', 0.95, 'measured', 24, true),
  supabase:           source('business', 0.95, 'measured', 24, true),
  ga4:                source('business', 0.85, 'sampled', 48, true),
  search_console:     source('business', 0.82, 'sampled', 168, true),
  brevo:              source('business', 0.88, 'measured', 72, true),
  crm_readonly:       source('business', 0.70, 'reported', 72, true),
  marketing_readonly: source('business', 0.70, 'reported', 72, true),

  // ---- external: kontrol etmediğimiz dünya ---------------------------------
  google_ads:         source('external', 0.75, 'reported', 24, true),
  meta_ads:           source('external', 0.72, 'reported', 24, true),
  market_observation: source('external', 0.60, 'observed', 72, true),
  competitor_page:    source('external', 0.58, 'observed', 72, true),
  browser:            source('external', 0.80, 'observed', 24, true),

  // ---- düşük güvenli girdiler ---------------------------------------------
  human_report:       source('business', 0.55, 'reported', 336),
  ai_inference:       source('technical', 0.40, 'inferred', 24)
});

/** Kayıtlı olmayan kaynaklar sessizce güvenilir sayılmaz. */
const UNKNOWN_SOURCE = source('external', 0.35, 'observed', 12, true);

export function getSourceProfile(sourceId) {
  return SOURCES[String(sourceId)] ?? { ...UNKNOWN_SOURCE, id: String(sourceId ?? 'unknown'), registered: false };
}

export function listSourceProfiles() {
  return Object.entries(SOURCES).map(([id, profile]) => ({ id, ...profile }));
}

/**
 * Tazelik katsayısı: gözlemin üstünden geçen süreye göre üstel azalma.
 * halfLifeHours kadar süre geçtiğinde katsayı 0.5 olur.
 *
 * Bu değer düğüme YAZILMAZ — sorgu anında hesaplanır, çünkü aynı kanıt
 * yarın daha az taze olacaktır.
 */
export function freshnessFactor(sourceId, observedAt, at = new Date()) {
  const profile = getSourceProfile(sourceId);
  const observed = observedAt ? new Date(observedAt).getTime() : Number.NaN;
  const now = at instanceof Date ? at.getTime() : new Date(at).getTime();
  if (!Number.isFinite(observed) || !Number.isFinite(now)) return 0.5;
  const ageHours = Math.max(0, (now - observed) / 3_600_000);
  return clamp01(2 ** (-ageHours / Math.max(1, profile.halfLifeHours)), 0);
}

function source(evidenceClass, reliability, mode, halfLifeHours, volatile = false) {
  return Object.freeze({
    class: assertEvidenceClass(evidenceClass),
    reliability: clamp01(reliability),
    mode: assertMeasurementMode(mode),
    halfLifeHours: Math.max(1, Number(halfLifeHours) || 24),
    volatile: volatile === true,
    registered: true
  });
}
