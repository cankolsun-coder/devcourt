/**
 * DevCourt v0.9.2 — Root Cause Intelligence veri modeli.
 *
 * Bu katman mevcut `evidence` kavramlarını değiştirmez; onları tek bir
 * sorgulanabilir gözlem modeline normalize eder.
 *
 *   evidence-ledger .... eylem kaydı (değişmez, hash zinciri)
 *   court-engine ....... release kapısı durumu (deterministik)
 *   intelligence ....... GÖZLEM (bu dosya) — neden-sonuç kurmak için kullanılır
 */

export const INTELLIGENCE_MODEL_VERSION = '0.9.2';

/** Kanıtın hangi dünyadan geldiği. Root cause raporu bu üç sütuna göre gruplanır. */
export const EVIDENCE_CLASSES = Object.freeze(['technical', 'business', 'external']);

/** Gözlemin biçimi. `metric` zaman serisine, `finding` koda, `event` bir ana bağlanır. */
export const EVIDENCE_KINDS = Object.freeze(['metric', 'event', 'finding', 'observation', 'artifact']);

/**
 * Kaynağın ölçüm doğası. Confidence hesabında reliability ile birlikte kullanılır:
 *   measured  — sistem-of-record'dan doğrudan okundu (sipariş, ödeme)
 *   sampled   — örneklenmiş/consent kaybı olan ölçüm (GA4, Search Console)
 *   reported  — üçüncü tarafın kendi beyanı (ad platformları)
 *   observed  — dışarıdan gözlemlendi (rakip fiyatı, sayfa çıktısı)
 *   derived   — başka kanıtlardan deterministik olarak hesaplandı
 *   inferred  — model çıkarımı, doğrulanmamış
 */
export const MEASUREMENT_MODES = Object.freeze(['measured', 'sampled', 'reported', 'observed', 'derived', 'inferred']);

/**
 * Düğümler arası ilişkiler. `supports`/`contradicts` Confidence Score'un
 * pozitif ve negatif terimlerini besler; diğerleri açıklanabilirlik içindir.
 */
export const RELATION_TYPES = Object.freeze(['supports', 'contradicts', 'correlates', 'precedes', 'explains', 'derived_from']);

/** Sprint 2 (Root Cause Engine) tarafından kullanılacak hipotez yaşam döngüsü. */
export const HYPOTHESIS_STATUSES = Object.freeze(['proposed', 'investigating', 'supported', 'refuted', 'inconclusive', 'accepted']);

const CLASS_SET = new Set(EVIDENCE_CLASSES);
const KIND_SET = new Set(EVIDENCE_KINDS);
const MODE_SET = new Set(MEASUREMENT_MODES);
const RELATION_SET = new Set(RELATION_TYPES);

export function assertEvidenceClass(value) {
  if (!CLASS_SET.has(value)) throw new TypeError(`Unsupported evidence class: ${value}`);
  return value;
}

export function assertEvidenceKind(value) {
  if (!KIND_SET.has(value)) throw new TypeError(`Unsupported evidence kind: ${value}`);
  return value;
}

export function assertMeasurementMode(value) {
  if (!MODE_SET.has(value)) throw new TypeError(`Unsupported measurement mode: ${value}`);
  return value;
}

export function assertRelationType(value) {
  if (!RELATION_SET.has(value)) throw new TypeError(`Unsupported relation type: ${value}`);
  return value;
}

export function clamp01(value, fallback = 0) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(1, Math.max(0, parsed));
}

export function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round(Number(value) * factor) / factor;
}

export function toIsoOrNull(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
