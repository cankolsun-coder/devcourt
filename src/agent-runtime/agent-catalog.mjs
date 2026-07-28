import { AGENT_ROLES } from './contracts.mjs';

export const AGENT_CATALOG = Object.freeze([
  agent('planner', 'Runtime Planner', 'Vakayı, branch bağlamını, riskini ve gerekli uzmanlıkları yürütülebilir bir plana dönüştürür.', ['case_intake', 'skill_graph', 'risk_profile'], 'read'),
  agent('repository', 'Repository Agent', 'İzole workspace içinde kodu okur, düzenler ve değişiklik üretir.', ['repository_read', 'repository_write', 'diff'], 'write'),
  agent('browser', 'Browser Agent', 'İzin verilen dış web kaynaklarını salt okunur olarak gözlemler ve sayfa kanıtı toplar.', ['web_fetch', 'page_evidence'], 'external'),
  agent('analytics', 'Analytics Agent', 'GA4 gibi ölçüm kaynaklarından veri çekerek performans ve funnel kanıtı üretir.', ['ga4_read', 'funnel_analysis'], 'external'),
  agent('commerce_research', 'Commerce Research Agent', 'Rakip teklifleri, efektif fiyatları, kampanya çerçevesini ve pazar anomalilerini analiz eder.', ['market_analysis', 'price_intelligence', 'shopify_catalog'], 'external'),
  agent('payment_analytics', 'Payment Analytics Agent', 'Ödeme başarısı, ödeme dönüşümü, iade ve finansal akış sinyallerini analiz eder.', ['payment_read', 'refund_analysis', 'checkout_funnel'], 'external'),
  agent('crm', 'CRM Agent', 'CRM/lifecycle, consent, event ve müşteri yaşam döngüsü sinyallerini değerlendirir.', ['crm_audit', 'lifecycle_analysis'], 'read'),
  agent('marketing', 'Marketing Agent', 'Kampanya, landing page, teklif, attribution ve büyüme fırsatlarını çapraz analiz eder.', ['campaign_analysis', 'growth_analysis'], 'read'),
  agent('verifier', 'Verification Agent', 'Diff, test, policy ve kabul kriterlerini makine tarafından doğrulanabilir kanıta dönüştürür.', ['tests', 'policy', 'evidence'], 'read'),
  agent('reviewer', 'Independent Reviewer', 'Repository agent çıktısını bağımsız olarak eleştirir; doğruluk, regresyon, güvenlik ve alan risklerini inceler.', ['independent_review', 'risk_review'], 'read'),
  agent('court', 'Court Agent', 'Deterministik policy, evidence ve reviewer kararlarını tek bir release kararında birleştirir.', ['court_verdict', 'release_gate'], 'read'),
  agent('delivery', 'Delivery Agent', 'Onaylanmış değişikliği GitHub PR veya yerel patch artifact olarak teslim eder.', ['github_pr', 'patch_artifact'], 'irreversible'),
  agent('rollback', 'Rollback Agent', 'Retained workspace checkpoint veya delivery artifact üzerinden geri dönüş işlemini yönetir.', ['rewind', 'rollback'], 'write')
]);

export function getAgentDefinition(role) {
  return AGENT_CATALOG.find((item) => item.id === role) ?? null;
}

export function publicAgentCatalog() {
  return AGENT_CATALOG.map((item) => ({ ...item }));
}

function agent(id, name, description, capabilities, defaultRisk) {
  return Object.freeze({ id, name, description, capabilities, defaultRisk });
}
