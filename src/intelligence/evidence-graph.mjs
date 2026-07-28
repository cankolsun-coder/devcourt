import { sha256 } from '../hash.mjs';
import {
  INTELLIGENCE_MODEL_VERSION,
  assertEvidenceKind,
  assertRelationType,
  clamp01,
  round,
  toIsoOrNull
} from './contracts.mjs';
import { freshnessFactor, getSourceProfile } from './source-registry.mjs';

/**
 * Evidence Graph — v0.9.2 Root Cause Intelligence çekirdeği.
 *
 * Mevcut sistemde kanıt, execution kaydının içinde düz bir dizi olarak yaşıyor:
 * sorgulanamıyor, vakalar arasında taşınamıyor ve birbiriyle ilişkilendirilemiyor.
 * Bu sınıf o kanıtı, ağırlıklandırılmış ve ilişkilendirilebilir bir grafa taşır.
 *
 * Tasarım kararları:
 *  - Düğüm kimliği İÇERİKTEN türetilir (kaynak + özne + metrik + dönem).
 *    Aynı metriği aynı dönem için tekrar toplamak yeni düğüm yaratmaz, günceller.
 *  - `reliability` kaynaktan gelir, `quality` gözlemin kendisinden hesaplanır;
 *    ikisi de düğüme yazılır çünkü zamanla değişmezler.
 *  - `freshness` YAZILMAZ, sorgu anında hesaplanır — aynı kanıt yarın daha az tazedir.
 */
export class EvidenceGraph {
  constructor({ caseId = null, projectId = null } = {}) {
    this.version = INTELLIGENCE_MODEL_VERSION;
    this.caseId = caseId;
    this.projectId = projectId;
    this.createdAt = new Date().toISOString();
    this.nodes = new Map();
    this.relations = new Map();
    this.outgoing = new Map();
    this.incoming = new Map();
  }

  /** Kanıt ekler veya aynı kimlikteki kanıtı günceller. Normalize edilmiş düğümü döndürür. */
  addEvidence(input) {
    const node = normalizeEvidence(input, { caseId: this.caseId, projectId: this.projectId });
    const existing = this.nodes.get(node.id);
    this.nodes.set(node.id, existing ? mergeEvidence(existing, node) : node);
    return this.nodes.get(node.id);
  }

  addEvidenceBatch(inputs = []) {
    return (Array.isArray(inputs) ? inputs : []).map((item) => this.addEvidence(item));
  }

  /**
   * İki kanıt arasında ilişki kurar. `weight` ilişkinin gücüdür (0..1);
   * Confidence hesabında kanıt ağırlığıyla çarpılır.
   */
  addRelation({ from, to, type, weight = 1, rationale = null } = {}) {
    assertRelationType(type);
    if (!this.nodes.has(from)) throw new Error(`Unknown evidence node: ${from}`);
    if (!this.nodes.has(to)) throw new Error(`Unknown evidence node: ${to}`);
    if (from === to) throw new Error('Evidence cannot relate to itself');
    const id = `REL-${sha256({ from, to, type }).slice(0, 16)}`;
    const relation = { id, from, to, type, weight: clamp01(weight, 1), rationale: rationale ? String(rationale).slice(0, 500) : null };
    this.relations.set(id, relation);
    index(this.outgoing, from, id);
    index(this.incoming, to, id);
    return relation;
  }

  getEvidence(id) { return this.nodes.get(id) ?? null; }
  listEvidence() { return [...this.nodes.values()]; }
  listRelations() { return [...this.relations.values()]; }

  /**
   * Kanıt sorgusu. Root Cause Engine bir hipotezi test ederken ilgili kanıt
   * kümesini buradan çeker.
   */
  query({ evidenceClass = null, source = null, kind = null, subjectId = null, subjectType = null, dimensions = null, metricName = null, since = null, until = null, minReliability = 0, minWeight = 0, at = new Date() } = {}) {
    const sinceMs = since ? new Date(since).getTime() : null;
    const untilMs = until ? new Date(until).getTime() : null;
    const dimensionFilters = dimensions ? Object.entries(dimensions) : null;
    return this.listEvidence().filter((node) => {
      if (evidenceClass && node.class !== evidenceClass) return false;
      if (source && node.source !== source) return false;
      if (kind && node.kind !== kind) return false;
      if (metricName && node.metric?.name !== metricName) return false;
      if (subjectId && node.subject?.id !== subjectId) return false;
      if (subjectType && node.subject?.type !== subjectType) return false;
      if (dimensionFilters && !dimensionFilters.every(([key, value]) => node.dimensions?.[key] === String(value))) return false;
      if (node.reliability < minReliability) return false;
      const observed = new Date(node.observedAt).getTime();
      if (sinceMs !== null && observed < sinceMs) return false;
      if (untilMs !== null && observed > untilMs) return false;
      if (minWeight > 0 && evidenceWeight(node, at) < minWeight) return false;
      return true;
    }).sort((a, b) => String(b.observedAt).localeCompare(String(a.observedAt)));
  }

  neighbors(id, { types = null, direction = 'both' } = {}) {
    const wanted = types ? new Set(types) : null;
    const collected = [];
    if (direction !== 'in') {
      for (const relationId of this.outgoing.get(id) ?? []) {
        const relation = this.relations.get(relationId);
        if (!wanted || wanted.has(relation.type)) collected.push({ relation, node: this.nodes.get(relation.to), direction: 'out' });
      }
    }
    if (direction !== 'out') {
      for (const relationId of this.incoming.get(id) ?? []) {
        const relation = this.relations.get(relationId);
        if (!wanted || wanted.has(relation.type)) collected.push({ relation, node: this.nodes.get(relation.from), direction: 'in' });
      }
    }
    return collected;
  }

  /** Bir kanıttan başlayarak `depth` adım genişleyen alt graf. Glass Box görselleştirmesi bunu kullanır. */
  subgraph(seedIds = [], { depth = 1, types = null } = {}) {
    const seen = new Set((Array.isArray(seedIds) ? seedIds : [seedIds]).filter((id) => this.nodes.has(id)));
    let frontier = [...seen];
    for (let step = 0; step < Math.max(0, depth); step += 1) {
      const next = [];
      for (const id of frontier) {
        for (const { node } of this.neighbors(id, { types })) {
          if (node && !seen.has(node.id)) { seen.add(node.id); next.push(node.id); }
        }
      }
      if (!next.length) break;
      frontier = next;
    }
    const nodes = [...seen].map((id) => this.nodes.get(id));
    const relations = this.listRelations().filter((item) => seen.has(item.from) && seen.has(item.to));
    return { nodes, relations };
  }

  /**
   * Bir kanıtın destek/çelişki dengesi. Confidence Score'un pozitif ve negatif
   * terimleri doğrudan buradan beslenir.
   */
  supportBalance(id, { at = new Date() } = {}) {
    const supporting = [];
    const contradicting = [];
    for (const { relation, node } of this.neighbors(id, { types: ['supports', 'contradicts'] })) {
      if (!node) continue;
      const contribution = round(evidenceWeight(node, at) * relation.weight);
      (relation.type === 'supports' ? supporting : contradicting).push({ id: node.id, label: node.label, source: node.source, contribution });
    }
    const supportWeight = round(supporting.reduce((sum, item) => sum + item.contribution, 0));
    const contradictionWeight = round(contradicting.reduce((sum, item) => sum + item.contribution, 0));
    return { supporting, contradicting, supportWeight, contradictionWeight, net: round(supportWeight - contradictionWeight) };
  }

  stats({ at = new Date() } = {}) {
    const nodes = this.listEvidence();
    const byClass = {};
    const bySource = {};
    for (const node of nodes) {
      byClass[node.class] = (byClass[node.class] ?? 0) + 1;
      bySource[node.source] = (bySource[node.source] ?? 0) + 1;
    }
    const weights = nodes.map((node) => evidenceWeight(node, at));
    return {
      evidence: nodes.length,
      relations: this.relations.size,
      byClass,
      bySource,
      contradictions: this.listRelations().filter((item) => item.type === 'contradicts').length,
      averageWeight: weights.length ? round(weights.reduce((sum, value) => sum + value, 0) / weights.length) : 0,
      unregisteredSources: [...new Set(nodes.filter((node) => node.sourceRegistered === false).map((node) => node.source))]
    };
  }

  toJSON() {
    return {
      version: this.version,
      caseId: this.caseId,
      projectId: this.projectId,
      createdAt: this.createdAt,
      nodes: this.listEvidence(),
      relations: this.listRelations()
    };
  }

  static fromJSON(payload = {}) {
    const graph = new EvidenceGraph({ caseId: payload.caseId ?? null, projectId: payload.projectId ?? null });
    graph.createdAt = payload.createdAt ?? graph.createdAt;
    for (const node of payload.nodes ?? []) graph.nodes.set(node.id, node);
    for (const relation of payload.relations ?? []) {
      if (!graph.nodes.has(relation.from) || !graph.nodes.has(relation.to)) continue;
      graph.relations.set(relation.id, relation);
      index(graph.outgoing, relation.from, relation.id);
      index(graph.incoming, relation.to, relation.id);
    }
    return graph;
  }
}

/**
 * Kanıtın anlık ağırlığı: kaynak güvenilirliği × gözlem kalitesi × tazelik.
 *
 * Dönemi kapanmış kanıt BAYATLAMAZ. "Haziran siparişi 120" ifadesi Temmuz'da da
 * doğrudur — kapalı bir tarihsel olgudur. Bayatlayan şey, dönemi olmayan anlık
 * gözlemdir ("rakip fiyatı şu an 700"). Kanıtın analiz edilen olayla zamansal
 * alakası ayrı bir sorudur ve `scoreTemporalCorrelation` ile ölçülür; burada
 * ikisini karıştırmak tarihsel analizi imkânsız hâle getirir.
 */
export function evidenceWeight(node, at = new Date()) {
  if (!node) return 0;
  const freshness = node.period ? 1 : freshnessFactor(node.source, node.observedAt, at);
  return round(node.reliability * node.quality * freshness);
}

export function normalizeEvidence(input = {}, { caseId = null, projectId = null } = {}) {
  const source = String(input.source ?? 'unknown');
  const profile = getSourceProfile(source);
  const kind = assertEvidenceKind(input.kind ?? 'observation');
  const observedAt = toIsoOrNull(input.observedAt) ?? new Date().toISOString();
  const subject = normalizeSubject(input.subject);
  const metric = normalizeMetric(input.metric);
  const period = normalizePeriod(input.period);
  const status = normalizeStatus(input.status);
  const quality = input.quality === undefined ? assessQuality({ kind, metric, period, status, data: input.data }) : clamp01(input.quality);

  const node = {
    id: null,
    class: input.class ?? profile.class,
    source,
    sourceRegistered: profile.registered,
    kind,
    mode: input.mode ?? profile.mode,
    label: String(input.label ?? input.message ?? `${source}:${kind}`).slice(0, 300),
    subject,
    dimensions: normalizeDimensions(input.dimensions),
    metric,
    period,
    observedAt,
    status,
    reliability: clamp01(input.reliability === undefined ? profile.reliability : input.reliability),
    quality,
    impact: input.impact === undefined ? deriveImpact(metric) : clamp01(input.impact),
    data: input.data ?? null,
    provenance: {
      caseId: input.provenance?.caseId ?? input.caseId ?? caseId,
      projectId: input.provenance?.projectId ?? input.projectId ?? projectId,
      executionId: input.provenance?.executionId ?? null,
      agent: input.provenance?.agent ?? input.agent ?? null,
      toolId: input.provenance?.toolId ?? null,
      ledgerHash: input.provenance?.ledgerHash ?? null
    }
  };
  node.id = input.id ?? `EVD-${sha256(evidenceIdentity(node)).slice(0, 20).toUpperCase()}`;
  return node;
}

/**
 * Kimlik anahtarı. Dönem bilinen bir metrik için gözlem zamanı KİMLİĞE GİRMEZ —
 * "Torriden Serum · conversion_rate · Haziran" tek bir gerçektir, iki kez
 * toplandığında iki düğüm olmamalıdır. Dönemi olmayan gözlemler ise her
 * seferinde ayrı bir olgudur, bu yüzden gözlem zamanı kimliğe dahil edilir.
 *
 * `dimensions` aynı özne üzerindeki aynı metriği ayıran kırılımdır
 * (rakip adı, kanal, cihaz, kampanya). Bu boyut olmadan "Torriden Serum ·
 * rakip fiyatı · bugün" iki farklı rakip için tek düğüme çökerdi.
 */
export function evidenceIdentity(node) {
  return {
    source: node.source,
    kind: node.kind,
    subject: node.subject,
    dimensions: node.dimensions,
    metric: node.metric?.name ?? null,
    period: node.period,
    observedAt: node.period ? null : node.observedAt
  };
}

/**
 * Kanıt sınıfına göre varsayılan nedensel pencere (saat). Hipotez kütüphanesi
 * kategori bazında bunu ezer: fiyat 24s, checkout 12s, CRM 2 hafta, SEO 6 hafta.
 */
export const DEFAULT_CAUSAL_WINDOW_HOURS = Object.freeze({ technical: 12, business: 72, external: 48 });

/** Gözlem gecikmesi toleransı: sebep, sonuçtan bu kadar sonra fark edilmiş olabilir. */
export const DEFAULT_LAG_TOLERANCE_HOURS = 6;

/**
 * İki kanıtın zamansal olarak nedensel biçimde ilişkili olup olmadığını puanlar.
 *
 * Model:
 *  - Sebep sonuçtan ÖNCE ise: pencereye göre üstel azalma. Pencere kadar süre
 *    geçtiğinde skor 0.5'e düşer. Üstel seçildi çünkü "5 gün önce" ile
 *    "50 gün önce" arasındaki fark doğrusal bir farktan çok daha büyüktür.
 *  - Sebep sonuçtan SONRA gözlendiyse: tamamen elenmez. Gözlem gecikmesi
 *    gerçektir — sipariş düşüşü anında görülür, rakip fiyatı ancak bir sonraki
 *    tarama turunda yakalanır. Tolerans içinde hızlı azalan bir skor verilir,
 *    toleransın dışında 0.
 *  - Zaman çıpası dönem başlangıcıdır (`period.start`); olgu ne zaman
 *    BAŞLADIYSA nedensellik oradan hesaplanır, ne zaman raporlandığından değil.
 *
 * @param {object} cause  - önce geldiği varsayılan kanıt düğümü
 * @param {object} effect - sonuç olduğu varsayılan kanıt düğümü
 * @param {{windowHours?: number, lagToleranceHours?: number}} [options]
 * @returns {number} 0..1 arası zamansal korelasyon skoru
 */
export function scoreTemporalCorrelation(cause, effect, { windowHours = null, lagToleranceHours = DEFAULT_LAG_TOLERANCE_HOURS } = {}) {
  const causeAt = causalAnchor(cause);
  const effectAt = causalAnchor(effect);
  if (!Number.isFinite(causeAt) || !Number.isFinite(effectAt)) return 0;
  const window = Math.max(1, Number(windowHours) || DEFAULT_CAUSAL_WINDOW_HOURS[cause?.class] || 72);
  const tolerance = Math.max(1, Number(lagToleranceHours) || DEFAULT_LAG_TOLERANCE_HOURS);
  const deltaHours = (effectAt - causeAt) / 3_600_000;
  if (deltaHours < -tolerance) return 0;
  if (deltaHours < 0) return round(2 ** (deltaHours / tolerance));
  return round(2 ** (-deltaHours / window));
}

/** Nedensellik, olgunun raporlandığı değil BAŞLADIĞI ana bağlanır. */
function causalAnchor(node) {
  const anchor = node?.period?.start ?? node?.observedAt;
  return anchor ? new Date(anchor).getTime() : Number.NaN;
}

function normalizeSubject(subject) {
  if (!subject || typeof subject !== 'object') return { type: 'system', id: 'global', label: null };
  return {
    type: String(subject.type ?? 'system').slice(0, 60),
    id: String(subject.id ?? 'global').slice(0, 200),
    label: subject.label ? String(subject.label).slice(0, 200) : null
  };
}

/** Kırılım anahtarları deterministik sırada tutulur; kimlik hash'i sıraya duyarlı olmamalı. */
function normalizeDimensions(dimensions) {
  if (!dimensions || typeof dimensions !== 'object') return {};
  return Object.fromEntries(
    Object.entries(dimensions)
      .filter(([, value]) => value !== null && value !== undefined && value !== '')
      .map(([key, value]) => [String(key).slice(0, 60), String(value).slice(0, 200)])
      .sort(([a], [b]) => a.localeCompare(b))
  );
}

function normalizeMetric(metric) {
  if (!metric || typeof metric !== 'object' || !metric.name) return null;
  // `Number(null)` 0 döndürür. Guard olmadan "tabanı yok" ile "tabanı sıfır"
  // aynı şeye çöker; taban yokken delta yanlışlıkla değerin kendisi olur ve
  // assessQuality karşılaştırma varmış gibi kalite puanı ekler.
  const value = numeric(metric.value);
  const baseline = numeric(metric.baseline);
  const hasValue = value !== null;
  const hasBaseline = baseline !== null;
  const delta = hasValue && hasBaseline ? value - baseline : numeric(metric.delta);
  const sampleSize = numeric(metric.sampleSize);
  return {
    name: String(metric.name).slice(0, 120),
    value,
    unit: metric.unit ? String(metric.unit).slice(0, 30) : null,
    baseline,
    delta: delta === null ? null : round(delta, 6),
    deltaPercent: hasValue && hasBaseline && baseline !== 0
      ? round(((value - baseline) / Math.abs(baseline)) * 100, 2)
      : (numeric(metric.deltaPercent) === null ? null : round(numeric(metric.deltaPercent), 2)),
    sampleSize: sampleSize === null ? null : Math.max(0, Math.trunc(sampleSize))
  };
}

/** null/undefined/'' değerlerini 0'a çevirmeden eler. */
function numeric(value) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizePeriod(period) {
  if (!period || typeof period !== 'object') return null;
  const start = toIsoOrNull(period.start);
  const end = toIsoOrNull(period.end);
  if (!start || !end) return null;
  return start <= end ? { start, end } : { start: end, end: start };
}

function normalizeStatus(status) {
  const allowed = ['passed', 'failed', 'missing', 'blocked', 'not_applicable', 'observed'];
  return allowed.includes(status) ? status : 'observed';
}

/**
 * Gözlem kalitesi: kanıtın kendisinin ne kadar eksiksiz olduğu.
 * Kaynak güvenilirliğinden bağımsızdır — GA4 güvenilir bir kaynaktır ama
 * 3 oturumluk bir örneklem düşük kaliteli bir gözlemdir.
 */
export function assessQuality({ kind, metric, period, status, data } = {}) {
  if (status === 'missing' || status === 'blocked') return 0.1;
  if (status === 'not_applicable') return 0.2;
  let quality = 0.5;
  if (period) quality += 0.15;
  if (metric?.baseline !== null && metric?.baseline !== undefined) quality += 0.1;
  if (metric?.sampleSize) quality += metric.sampleSize >= 100 ? 0.15 : 0.07;
  if (data !== null && data !== undefined) quality += 0.1;
  if (kind === 'metric' && !Number.isFinite(metric?.value)) quality -= 0.25;
  return clamp01(round(quality, 3));
}

/** Metrik değişiminin büyüklüğünden iş etkisi türetir: %50 ve üzeri sapma tam etki sayılır. */
function deriveImpact(metric) {
  if (!metric || metric.deltaPercent === null) return 0.3;
  return clamp01(round(Math.min(1, Math.abs(metric.deltaPercent) / 50), 3));
}

function mergeEvidence(existing, incoming) {
  const newer = String(incoming.observedAt) >= String(existing.observedAt);
  return {
    ...existing,
    ...(newer ? incoming : {}),
    id: existing.id,
    data: incoming.data ?? existing.data,
    provenance: { ...existing.provenance, ...Object.fromEntries(Object.entries(incoming.provenance).filter(([, value]) => value !== null)) }
  };
}

function index(map, key, value) {
  const bucket = map.get(key);
  if (bucket) { if (!bucket.includes(value)) bucket.push(value); return; }
  map.set(key, [value]);
}
