import { EvidenceGraph } from './evidence-graph.mjs';

/**
 * Mevcut motorlardan Evidence Graph'a köprüler.
 *
 * v0.9.2'nin taşıyıcı prensibi: audit-engine, runtime-analysis ve
 * market-intelligence-engine DEĞİŞTİRİLMEZ. Çıktıları burada normalize edilir.
 * Böylece 76 mevcut test kırılmadan yeni zeka katmanı devreye girer.
 */

/** runtime-analysis.mjs `evidenceItem()` tipinden kanıt kaynağına eşleme. */
const RUNTIME_TYPE_SOURCES = Object.freeze({
  browser: 'browser',
  browser_page: 'browser',
  ga4: 'ga4',
  search_console: 'search_console',
  market_research: 'market_observation',
  shopify: 'shopify',
  iyzico: 'iyzico',
  crm: 'crm_readonly',
  brevo: 'brevo',
  marketing: 'marketing_readonly',
  marketing_campaigns: 'marketing_readonly',
  'brevo.campaigns': 'brevo',
  'google_ads.campaigns': 'google_ads',
  'meta_ads.insights': 'meta_ads',
  verification: 'verification',
  diff: 'diff',
  cross_functional: 'repository_audit'
});

/** Agent Runtime kanıt dizisini (`execution.evidence`) graf düğümlerine çevirir. */
export function fromRuntimeEvidence(items = [], { caseId = null, projectId = null, executionId = null, subject = null } = {}) {
  return (Array.isArray(items) ? items : []).map((item) => ({
    source: RUNTIME_TYPE_SOURCES[item.type] ?? String(item.type ?? 'unknown'),
    kind: item.type === 'diff' || item.type === 'verification' ? 'artifact' : 'observation',
    label: item.message ?? item.type,
    status: item.status,
    subject: subject ?? { type: 'case', id: caseId ?? 'global' },
    dimensions: { evidenceType: item.type, url: item.data?.url ?? null },
    observedAt: item.observedAt,
    data: item.data ?? null,
    provenance: { caseId, projectId, executionId, agent: item.agent ?? null }
  }));
}

/** audit-engine / commerce-audit-engine bulgularını teknik kanıta çevirir. */
export function fromAuditFindings(report = {}, { caseId = null, projectId = null, source = 'repository_audit' } = {}) {
  const findings = Array.isArray(report.findings) ? report.findings : [];
  const observedAt = report.generatedAt ?? report.completedAt ?? new Date().toISOString();
  return findings.filter((item) => item.status !== 'resolved').map((item) => ({
    source,
    class: 'technical',
    kind: 'finding',
    label: `${item.code} · ${item.message ?? ''}`.trim(),
    status: 'failed',
    impact: SEVERITY_IMPACT[item.severity] ?? 0.3,
    subject: { type: 'file', id: item.file ?? 'project', label: item.file ?? null },
    dimensions: { code: item.code, line: item.line ?? null },
    observedAt,
    data: { code: item.code, severity: item.severity, file: item.file ?? null, line: item.line ?? null, domain: item.domain ?? null },
    provenance: { caseId, projectId }
  }));
}

const SEVERITY_IMPACT = Object.freeze({ info: 0.05, low: 0.2, medium: 0.45, high: 0.7, critical: 1 });

/**
 * market-intelligence-engine çıktısını dış kanıta çevirir.
 * Rakip teklifleri gözlem, anomaliler ise bu gözlemlerden TÜRETİLMİŞ bulgu olur;
 * ilişki `derived_from` ile korunur, böylece rapor "bu anomali hangi teklifi
 * gözlemlediğimiz için üretildi" sorusunu cevaplayabilir.
 */
export function fromMarketAnalysis(analysis = {}, { caseId = null, projectId = null } = {}) {
  const product = analysis.product ?? {};
  const subject = { type: 'product', id: String(product.id ?? product.sku ?? 'unknown'), label: product.name ?? null };
  const observedAt = analysis.generatedAt ?? product.observedAt ?? new Date().toISOString();
  const nodes = [];
  const relations = [];

  const ownPrice = {
    source: 'shopify',
    kind: 'metric',
    label: `${product.name ?? 'Ürün'} · kendi efektif fiyatımız`,
    subject,
    observedAt,
    metric: { name: 'own_effective_price', value: analysis.ownOffer?.effectivePrice ?? null, unit: product.currency ?? 'TRY' },
    data: analysis.ownOffer ?? null,
    provenance: { caseId, projectId }
  };
  nodes.push(ownPrice);

  for (const offer of analysis.competitorOffers ?? []) {
    nodes.push({
      source: 'market_observation',
      kind: 'metric',
      label: `${offer.seller} · efektif fiyat`,
      subject,
      dimensions: { seller: offer.seller },
      observedAt: offer.observedAt ?? observedAt,
      metric: { name: 'competitor_effective_price', value: offer.effectivePrice, unit: product.currency ?? 'TRY', baseline: analysis.ownOffer?.effectivePrice ?? null },
      data: offer,
      provenance: { caseId, projectId }
    });
  }

  for (const anomaly of analysis.anomalies ?? []) {
    nodes.push({
      source: 'market_observation',
      kind: 'finding',
      label: anomaly.message ?? anomaly.type,
      status: 'failed',
      impact: SEVERITY_IMPACT[anomaly.severity] ?? 0.45,
      subject,
      dimensions: { seller: anomaly.seller, anomaly: anomaly.type },
      observedAt,
      data: { type: anomaly.type, severity: anomaly.severity, seller: anomaly.seller, evidence: anomaly.evidence ?? null },
      provenance: { caseId, projectId }
    });
    relations.push({ anomalyType: anomaly.type, seller: anomaly.seller });
  }

  return { nodes, relations };
}

/**
 * Bir vaka için birleşik Evidence Graph kurar ve türetilmiş kanıt ilişkilerini bağlar.
 * Root Cause Engine (Sprint 2) girdi olarak bunu alacak.
 */
export function buildCaseEvidenceGraph({ caseId = null, projectId = null, runtimeEvidence = [], auditReport = null, marketAnalysis = null, subject = null } = {}) {
  const graph = new EvidenceGraph({ caseId, projectId });
  graph.addEvidenceBatch(fromRuntimeEvidence(runtimeEvidence, { caseId, projectId, subject }));
  if (auditReport) graph.addEvidenceBatch(fromAuditFindings(auditReport, { caseId, projectId }));

  if (marketAnalysis) {
    const { nodes } = fromMarketAnalysis(marketAnalysis, { caseId, projectId });
    const added = graph.addEvidenceBatch(nodes);
    const offers = added.filter((node) => node.metric?.name === 'competitor_effective_price');
    for (const anomalyNode of added.filter((node) => node.kind === 'finding')) {
      const seller = anomalyNode.data?.seller;
      for (const offerNode of offers.filter((node) => !seller || node.data?.seller === seller)) {
        graph.addRelation({ from: anomalyNode.id, to: offerNode.id, type: 'derived_from', weight: 1, rationale: `${anomalyNode.data?.type} anomalisi bu teklif gözleminden türetildi.` });
      }
    }
  }

  return graph;
}
