import { sha256 } from './hash.mjs';

const DOMAIN_SKILLS = Object.freeze({
  commerce: ['commerce-architect', 'conversion-cro'], seo: ['technical-seo', 'content-merchandising'], crm: ['crm-lifecycle', 'analytics-measurement'],
  design: ['design-system', 'conversion-cro'], accessibility: ['accessibility'], security: ['application-security', 'privacy-consent'],
  testing: ['test-regression'], performance: ['performance'], debugging: ['debugging-reliability'], operations: ['devops-release'],
  marketing: ['growth-marketing', 'content-merchandising'], advertising: ['paid-media', 'analytics-measurement'], analytics: ['analytics-measurement'],
  privacy: ['privacy-consent'], product: ['product-strategy']
});

const PLAYBOOK = Object.freeze([
  play('seo', 'growth', 'Schema.org kapsamını ticari sayfalara genişlet', ['STRUCTURED_DATA_NOT_DETECTED'], 5, 2, 0.92,
    'Ürün, marka, breadcrumb, organizasyon ve uygun koleksiyon sayfalarında yapılandırılmış veri kapsamını tanımla.', ['Rich result eligibility', 'Indexed product coverage', 'Structured-data validation pass rate']),
  play('seo', 'foundation', 'Teknik indekslenebilirlik sözleşmesi oluştur', ['ROBOTS_TXT_MISSING', 'SITEMAP_MISSING', 'CANONICAL_MISSING'], 5, 2, 0.98,
    'Canonical, robots, sitemap ve noindex sınıflandırmasını tek route manifestinden üret ve CI içinde doğrula.', ['Valid canonical rate', 'Sitemap route coverage', 'Accidental indexable private routes']),
  play('crm', 'growth', 'Lifecycle otomasyon haritasını tamamla', ['CRM_EVENT_CONTRACT_NOT_DETECTED'], 5, 3, 0.9,
    'Müşteri event sözleşmesini kur; welcome, browse, cart, checkout, post-purchase, review, replenishment ve win-back akışlarını event bazlı tasarla.', ['Identified event coverage', 'Lifecycle revenue share', 'Duplicate event rate']),
  play('crm', 'governance', 'İzin ve suppression katmanını merkezileştir', ['CRM_CONSENT_SUPPRESSION_NOT_DETECTED'], 5, 3, 0.97,
    'Consent, unsubscribe, hard bounce, complaint ve iletişim frekansı kararlarını bütün kanallar için tek policy servisine bağla.', ['Suppression enforcement rate', 'Complaint rate', 'Unsubscribe processing latency']),
  play('commerce', 'foundation', 'Kritik ticaret yolculuklarını sözleşme testine bağla', ['CRITICAL_JOURNEY_NOT_EVIDENCED', 'REQUIRED_CAPABILITY_TESTS_MISSING'], 5, 4, 0.96,
    'Sepet, checkout, ödeme, sipariş, stok, kargo, iptal ve iade yaşam döngülerini deterministik contract ve browser testleriyle kanıtla.', ['Critical journey pass rate', 'Escaped commerce defects', 'Mean time to detect']),
  play('commerce', 'capability', 'Eksik ticaret kabiliyetlerini operasyon sırasına göre tamamla', ['REQUIRED_CAPABILITY_NOT_DETECTED'], 5, 5, 0.95,
    'Eksik kabiliyetleri ödeme öncesi ve sipariş sonrası bağımlılıklarına göre sırala; sahte UI yerine gerçek veri ve durum geçişleri uygula.', ['Capability maturity', 'Operational completion rate', 'Manual intervention count']),
  play('design', 'quality', 'Tasarım sistemini ölçülebilir component sözleşmesine dönüştür', ['RESPONSIVE_CSS_NOT_DETECTED', 'INVALID_LINK_TARGET', 'PLACEHOLDER_COPY'], 4, 3, 0.88,
    'Token, component state, responsive breakpoint, empty/loading/error state ve content-density kurallarını belgele; visual regression kanıtı ekle.', ['Visual regression pass rate', 'Component reuse', 'UI inconsistency findings']),
  play('accessibility', 'quality', 'Erişilebilir etkileşim kalite kapısı kur', ['IMAGE_ALT_MISSING', 'FORM_LABEL_MISSING', 'FOCUS_STYLE_NOT_DETECTED', 'DOCUMENT_LANGUAGE_MISSING'], 4, 3, 0.95,
    'Semantic markup, keyboard flow, label, focus, error announcement ve reduced-motion kontrollerini axe ve manuel klavye senaryolarına bağla.', ['Critical accessibility findings', 'Keyboard journey pass rate', 'Accessible-name coverage']),
  play('performance', 'quality', 'Route bazlı performans bütçeleri tanımla', ['LARGE_SOURCE_FILE', 'RENDER_BLOCKING_SCRIPT', 'IMAGE_DIMENSIONS_MISSING', 'IMAGE_LAZY_LOADING_MISSING'], 4, 3, 0.86,
    'Ana sayfa, koleksiyon, PDP, sepet ve checkout için JS, CSS, görsel ve Core Web Vitals bütçeleri belirle; CI kapısı oluştur.', ['LCP', 'INP', 'CLS', 'JavaScript transferred per route']),
  play('security', 'risk', 'Güvenlik engellerini merge öncesi zorunlu kapıya dönüştür', ['CSP_NOT_DETECTED', 'UNSAFE_HTML_SINK', 'DYNAMIC_CODE_EXECUTION', 'PRIVILEGED_KEY_CLIENT_SIGNAL', 'SECRET_PATTERN', 'ENV_FILE_PRESENT'], 5, 3, 0.98,
    'Secret scan, CSP, authz, client-key, HTML sink ve dependency kontrollerini fail-closed release gate olarak çalıştır.', ['Critical security findings', 'Secret exposure count', 'Policy bypass attempts']),
  play('debugging', 'reliability', 'Gözlemlenebilirlik ve hata taksonomisi kur', ['ERROR_MONITORING_NOT_DETECTED', 'EMPTY_CATCH_BLOCK', 'CONSOLE_LOG', 'FIXME_PRESENT'], 5, 3, 0.92,
    'Unhandled error capture, correlation ID, structured log, retry taxonomy ve kullanıcıya güvenli hata durumlarını tek operasyon standardına bağla.', ['Unhandled error rate', 'MTTD', 'MTTR', 'Errors with correlation ID']),
  play('operations', 'foundation', 'Release ve rollback protokolünü standardize et', ['CI_WORKFLOW_NOT_DETECTED', 'LOCKFILE_MISSING', 'PROJECT_README_MISSING'], 4, 3, 0.94,
    'CI, lockfile, environment separation, migration verification, release checklist ve rollback kanıtını repository sözleşmesine ekle.', ['Successful release rate', 'Rollback readiness', 'Change failure rate']),
  play('marketing', 'growth', 'Kampanya işletim sistemini kur', ['REQUIRED_CAPABILITY_NOT_DETECTED'], 5, 4, 0.78,
    'Kampanya brief, hedef kitle, marj, stok, creative, landing page, kupon, UTM, ölçüm ve kapanış kontrollerini tek vaka akışına bağla.', ['Campaign launch lead time', 'Campaign QA pass rate', 'Contribution margin']),
  play('advertising', 'growth', 'Paid media ölçüm hazırlığını doğrula', [], 4, 3, 0.72,
    'Ürün feed kalitesi, UTM standardı, pixel/server event deduplication, consent ve landing-page message match denetimi oluştur.', ['Event match quality', 'Feed rejection rate', 'Attributed conversion coverage']),
  play('conversion', 'experiment', 'Kanıt tabanlı CRO deney kuyruğu oluştur', [], 4, 2, 0.75,
    'PDP güven sinyalleri, ürün karşılaştırma, sepet sürtünmesi ve checkout form yoğunluğu için hipotez, primary metric ve guardrail içeren deneyler tasarla.', ['Add-to-cart rate', 'Checkout completion rate', 'Revenue per session']),
  play('content', 'growth', 'İçerik ve merchandising niyet haritası çıkar', [], 4, 3, 0.74,
    'Cilt ihtiyacı, içerik maddesi, ürün tipi, marka ve rutin niyetlerini koleksiyon, rehber, arama synonym ve kampanya modüllerine eşleştir.', ['Organic landing coverage', 'Search exit rate', 'Collection conversion rate']),
  play('analytics', 'foundation', 'North-star ve funnel ölçüm sözleşmesi oluştur', [], 5, 3, 0.84,
    'Event, identity, consent, source, KPI formülü, owner ve veri tazeliğini tek measurement planında tanımla.', ['Event validity', 'Unknown user rate', 'Dashboard freshness']),
  play('product', 'strategy', 'Defect, capability, growth ve experiment portföylerini ayır', [], 4, 2, 0.9,
    'Backlogu dört portföye ayır; her iş için etki, güven, efor, risk, bağımlılık ve başarı metriği belirle.', ['Roadmap evidence coverage', 'Work in progress', 'Outcome completion rate'])
]);

export function createOpportunityPortfolio(report, { projectName = report?.project?.name ?? 'Project', enabledSkillIds = [] } = {}) {
  const findings = Array.isArray(report?.findings) ? report.findings.filter((item) => item.status !== 'resolved') : [];
  const codes = new Set(findings.map((item) => item.code));
  const domains = new Set(findings.map((item) => item.domain));
  const enabled = new Set(enabledSkillIds);
  const opportunities = [];

  for (const entry of PLAYBOOK) {
    const matched = entry.triggerCodes.filter((code) => codes.has(code));
    const proactive = entry.triggerCodes.length === 0;
    if (!proactive && !matched.length) continue;
    const evidence = findings.filter((item) => matched.includes(item.code)).slice(0, 12);
    const evidenceStrength = evidence.length ? Math.min(1, 0.65 + evidence.length * 0.04) : 0.55;
    const confidence = Math.round(Math.min(1, entry.confidence * evidenceStrength) * 100);
    const score = priorityScore(entry.impact, entry.effort, confidence, entry.kind);
    const skills = DOMAIN_SKILLS[entry.domain] ?? [];
    opportunities.push({
      id: `OPP-${sha256({ projectName, title: entry.title, evidence: evidence.map((item) => item.id) }).slice(0, 10).toUpperCase()}`,
      projectName, domain: entry.domain, kind: entry.kind, title: entry.title, rationale: entry.rationale,
      classification: evidence.length ? 'evidence_backed' : 'proactive_opportunity', evidenceStrength: evidence.length ? 'direct' : 'inferred',
      impact: entry.impact, effort: entry.effort, confidence, priorityScore: score,
      priority: score >= 80 ? 'P1' : score >= 58 ? 'P2' : 'P3', risk: riskFor(entry.domain, entry.kind),
      evidence: evidence.map((item) => ({ id: item.id, code: item.code, severity: item.severity, file: item.file, message: item.message })),
      successMetrics: entry.successMetrics, requiredSkills: skills,
      skillAvailability: skills.map((id) => ({ id, enabled: enabled.size ? enabled.has(id) : true })),
      safeToAutomate: safeToAutomate(entry.domain, entry.kind, evidence),
      requiresHumanApproval: ['commerce', 'security', 'privacy', 'crm', 'advertising'].includes(entry.domain),
      dependencies: inferDependencies(entry.domain, codes, domains),
      nextAction: entry.rationale
    });
  }

  return opportunities.sort((a, b) => b.priorityScore - a.priorityScore || a.title.localeCompare(b.title));
}

export function summarizeOpportunityPortfolio(opportunities) {
  const list = Array.isArray(opportunities) ? opportunities : [];
  return {
    total: list.length,
    p1: list.filter((item) => item.priority === 'P1').length,
    p2: list.filter((item) => item.priority === 'P2').length,
    p3: list.filter((item) => item.priority === 'P3').length,
    defects: list.filter((item) => item.classification === 'evidence_backed').length,
    proactive: list.filter((item) => item.classification === 'proactive_opportunity').length,
    safeToAutomate: list.filter((item) => item.safeToAutomate).length,
    domains: [...new Set(list.map((item) => item.domain))]
  };
}

function play(domain, kind, title, triggerCodes, impact, effort, confidence, rationale, successMetrics) {
  return { domain, kind, title, triggerCodes, impact, effort, confidence, rationale, successMetrics };
}
function priorityScore(impact, effort, confidence, kind) {
  const kindWeight = { risk: 1.18, foundation: 1.12, capability: 1.1, quality: 1, reliability: 1.08, growth: 0.94, experiment: 0.86, strategy: 0.9, governance: 1.12 }[kind] ?? 1;
  return Math.max(1, Math.min(100, Math.round(((impact * confidence) / Math.max(1, effort)) * 0.22 * kindWeight)));
}
function riskFor(domain, kind) {
  if (['security', 'privacy'].includes(domain)) return 'critical';
  if (['commerce', 'crm', 'advertising'].includes(domain)) return 'high';
  if (kind === 'foundation' || kind === 'capability') return 'medium';
  return 'low';
}
function safeToAutomate(domain, kind, evidence) {
  if (['security', 'privacy', 'commerce', 'crm', 'advertising'].includes(domain)) return false;
  if (kind === 'experiment' || !evidence.length) return false;
  return evidence.every((item) => ['low', 'medium'].includes(item.severity));
}
function inferDependencies(domain, codes, domains) {
  const result = new Set();
  if (['marketing', 'advertising', 'conversion', 'content'].includes(domain)) result.add('analytics-measurement');
  if (domain === 'crm') result.add('privacy-consent');
  if (domain === 'commerce' && codes.has('REQUIRED_CAPABILITY_NOT_DETECTED')) result.add('commerce-domain-model');
  if (domain === 'design' && domains.has('accessibility')) result.add('accessibility-review');
  if (domain === 'operations') result.add('branch-protection');
  return [...result];
}
