import { sha256 } from '../hash.mjs';
import { INTELLIGENCE_MODEL_VERSION, round, toIsoOrNull } from './contracts.mjs';
import { EvidenceGraph } from './evidence-graph.mjs';

/**
 * Business Twin — v0.9.2 Sprint 3.
 *
 * Audit'te tespit edilen G6 boşluğunu kapatır: COSMOSKIN verisi bugüne kadar
 * sisteme yalnızca vakanın üzerindeki serbest alanlarla giriyordu
 * (`courtCase.marketObservation`, `.crmQuery`, `.shopifyResource`…). Kalıcı bir
 * varlık modeli olmadığı için ürün bazlı zaman serisi ve dönem karşılaştırması
 * mümkün değildi.
 *
 * Twin iki şey tutar:
 *  1. Varlıklar — ürün, rakip, kampanya, segment, kanal, sayfa.
 *  2. Metrik serileri — her varlık için dönemlenmiş ölçüm noktaları.
 *
 * Twin kendi başına yorum yapmaz. `toEvidenceGraph()` ile dönem karşılaştırması
 * yapıp kanıt üretir; yorumu Root Cause Engine yapar.
 */

export const ENTITY_TYPES = Object.freeze(['product', 'competitor', 'campaign', 'segment', 'channel', 'page']);

const ENTITY_COLLECTIONS = Object.freeze({
  product: 'products',
  competitor: 'competitors',
  campaign: 'campaigns',
  segment: 'segments',
  channel: 'channels',
  page: 'pages'
});

export class BusinessTwin {
  constructor({ projectId = null, name = null, currency = 'TRY' } = {}) {
    this.version = INTELLIGENCE_MODEL_VERSION;
    this.projectId = projectId;
    this.name = name;
    this.currency = currency;
    this.entities = new Map();
    this.points = new Map();
  }

  upsertEntity(type, input = {}) {
    if (!ENTITY_TYPES.includes(type)) throw new TypeError(`Unsupported entity type: ${type}`);
    const id = String(input.id ?? input.sku ?? input.handle ?? '').trim();
    if (!id) throw new TypeError(`${type} requires an id`);
    const key = `${type}:${id}`;
    const existing = this.entities.get(key);
    const entity = {
      ...existing,
      ...stripUndefined(input),
      type,
      id,
      label: input.label ?? input.title ?? input.name ?? existing?.label ?? id,
      updatedAt: new Date().toISOString(),
      createdAt: existing?.createdAt ?? new Date().toISOString()
    };
    this.entities.set(key, entity);
    return entity;
  }

  upsertProduct(input) { return this.upsertEntity('product', input); }
  upsertCompetitor(input) { return this.upsertEntity('competitor', input); }
  upsertCampaign(input) { return this.upsertEntity('campaign', input); }
  upsertSegment(input) { return this.upsertEntity('segment', input); }

  getEntity(type, id) { return this.entities.get(`${type}:${id}`) ?? null; }
  listEntities(type = null) {
    const all = [...this.entities.values()];
    return type ? all.filter((item) => item.type === type) : all;
  }

  /**
   * Dönemlenmiş bir ölçüm noktası kaydeder. Aynı varlık + metrik + kırılım +
   * dönem için tekrar çağrılırsa nokta güncellenir, çoğalmaz.
   */
  recordMetric({ subjectType = 'product', subjectId, metric, value, unit = null, sampleSize = null, period, dimensions = {}, source, observedAt = null } = {}) {
    const start = toIsoOrNull(period?.start);
    const end = toIsoOrNull(period?.end);
    if (!start || !end) throw new TypeError('Metric point requires a period with start and end');
    if (!metric) throw new TypeError('Metric point requires a metric name');
    if (!source) throw new TypeError('Metric point requires a source');
    const numeric = Number(value);
    const normalizedDimensions = normalizeDimensions(dimensions);
    const point = {
      id: `PT-${sha256({ subjectType, subjectId, metric, dimensions: normalizedDimensions, start, end }).slice(0, 16).toUpperCase()}`,
      subject: { type: subjectType, id: String(subjectId ?? 'global'), label: this.getEntity(subjectType, subjectId)?.label ?? null },
      metric: String(metric),
      value: Number.isFinite(numeric) ? numeric : null,
      unit,
      sampleSize: Number.isFinite(Number(sampleSize)) ? Math.max(0, Math.trunc(Number(sampleSize))) : null,
      period: { start, end },
      dimensions: normalizedDimensions,
      source: String(source),
      observedAt: toIsoOrNull(observedAt) ?? end
    };
    this.points.set(point.id, point);
    return point;
  }

  recordMetrics(points = []) {
    return (Array.isArray(points) ? points : []).map((point) => this.recordMetric(point));
  }

  /** Bir varlık+metrik için dönem başlangıcına göre sıralı zaman serisi. */
  series({ subjectId = null, subjectType = null, metric = null, dimensions = null } = {}) {
    const filters = dimensions ? Object.entries(normalizeDimensions(dimensions)) : null;
    return [...this.points.values()]
      .filter((point) => (!subjectId || point.subject.id === subjectId)
        && (!subjectType || point.subject.type === subjectType)
        && (!metric || point.metric === metric)
        && (!filters || filters.every(([key, value]) => point.dimensions[key] === value)))
      .sort((a, b) => a.period.start.localeCompare(b.period.start));
  }

  /**
   * İki dönemi karşılaştırır. Önceki dönem verilmezse serideki bir önceki nokta
   * taban alınır — "geçen aya göre" varsayılan iş sorusudur.
   */
  comparePeriods({ subjectId, subjectType = 'product', metric, period, previousPeriod = null, dimensions = null } = {}) {
    const series = this.series({ subjectId, subjectType, metric, dimensions });
    const current = series.find((point) => point.period.start === toIsoOrNull(period?.start) && point.period.end === toIsoOrNull(period?.end));
    if (!current) return null;
    const baselinePoint = previousPeriod
      ? series.find((point) => point.period.start === toIsoOrNull(previousPeriod.start) && point.period.end === toIsoOrNull(previousPeriod.end))
      : series.filter((point) => point.period.start < current.period.start).at(-1);
    return {
      current,
      baselinePoint: baselinePoint ?? null,
      metric: {
        name: current.metric,
        value: current.value,
        unit: current.unit,
        baseline: baselinePoint?.value ?? null,
        sampleSize: current.sampleSize
      }
    };
  }

  /**
   * Twin'i kanıt grafına dönüştürür. Her metrik serisi için istenen dönem ile
   * karşılaştırma dönemi arasında bir kanıt düğümü üretilir.
   *
   * Karşılaştırma tabanı olmayan metrikler de taşınır ama `assessQuality()`
   * onlara daha düşük kalite verir — taban olmadan yön okunamaz.
   */
  toEvidenceGraph({ period, previousPeriod = null, subjectId = null, caseId = null, includeSubjects = null } = {}) {
    const graph = new EvidenceGraph({ caseId, projectId: this.projectId });
    const start = toIsoOrNull(period?.start);
    const end = toIsoOrNull(period?.end);
    if (!start || !end) throw new TypeError('Evidence graph projection requires a period');
    const wanted = includeSubjects ? new Set(includeSubjects) : null;

    for (const point of this.points.values()) {
      if (point.period.start !== start || point.period.end !== end) continue;
      if (subjectId && point.subject.id !== subjectId) continue;
      if (wanted && !wanted.has(point.subject.id)) continue;
      const comparison = this.comparePeriods({
        subjectId: point.subject.id,
        subjectType: point.subject.type,
        metric: point.metric,
        period,
        previousPeriod,
        dimensions: point.dimensions
      });
      graph.addEvidence({
        source: point.source,
        kind: 'metric',
        label: describePoint(point, comparison?.metric?.baseline ?? null),
        subject: point.subject,
        dimensions: point.dimensions,
        period: point.period,
        observedAt: point.observedAt,
        metric: comparison?.metric ?? { name: point.metric, value: point.value, unit: point.unit, sampleSize: point.sampleSize },
        data: { pointId: point.id, baselinePeriod: comparison?.baselinePoint?.period ?? null },
        provenance: { caseId, projectId: this.projectId }
      });
    }
    return graph;
  }

  snapshot() {
    const byType = Object.fromEntries(ENTITY_TYPES.map((type) => [ENTITY_COLLECTIONS[type], this.listEntities(type).length]));
    return {
      version: this.version,
      projectId: this.projectId,
      name: this.name,
      currency: this.currency,
      entities: byType,
      metricPoints: this.points.size,
      metrics: [...new Set([...this.points.values()].map((point) => point.metric))].sort(),
      sources: [...new Set([...this.points.values()].map((point) => point.source))].sort()
    };
  }

  toJSON() {
    return {
      version: this.version,
      projectId: this.projectId,
      name: this.name,
      currency: this.currency,
      entities: [...this.entities.values()],
      points: [...this.points.values()]
    };
  }

  static fromJSON(payload = {}) {
    const twin = new BusinessTwin({ projectId: payload.projectId ?? null, name: payload.name ?? null, currency: payload.currency ?? 'TRY' });
    for (const entity of payload.entities ?? []) twin.entities.set(`${entity.type}:${entity.id}`, entity);
    for (const point of payload.points ?? []) twin.points.set(point.id, point);
    return twin;
  }
}

function describePoint(point, baseline) {
  const label = point.subject.label ?? point.subject.id;
  if (baseline === null || baseline === undefined || !Number.isFinite(point.value) || baseline === 0) {
    return `${label} · ${point.metric}: ${formatValue(point.value, point.unit)}`;
  }
  const deltaPercent = round(((point.value - baseline) / Math.abs(baseline)) * 100, 1);
  const direction = deltaPercent > 0 ? '↑' : deltaPercent < 0 ? '↓' : '→';
  return `${label} · ${point.metric}: ${formatValue(point.value, point.unit)} ${direction} %${Math.abs(deltaPercent)}`;
}

function formatValue(value, unit) {
  if (!Number.isFinite(value)) return '—';
  const rendered = Math.abs(value) >= 1_000 ? value.toLocaleString('tr-TR') : String(round(value, 4));
  return unit ? `${rendered} ${unit}` : rendered;
}

function normalizeDimensions(dimensions) {
  if (!dimensions || typeof dimensions !== 'object') return {};
  return Object.fromEntries(
    Object.entries(dimensions)
      .filter(([, value]) => value !== null && value !== undefined && value !== '')
      .map(([key, value]) => [String(key).slice(0, 60), String(value).slice(0, 200)])
      .sort(([a], [b]) => a.localeCompare(b))
  );
}

function stripUndefined(input) {
  return Object.fromEntries(Object.entries(input ?? {}).filter(([, value]) => value !== undefined));
}
