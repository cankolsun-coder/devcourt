export const AUTOMATION_PROFILES = Object.freeze([
  profile('full-health', 'Genel Sağlık Kontrolü', 'Tüm teknik, ticari ve büyüme katmanlarını birlikte değerlendirir.', 'general', ['commerce-architect','technical-seo','crm-lifecycle','design-system','accessibility','application-security','test-regression','performance','debugging-reliability','devops-release','growth-marketing','analytics-measurement'], ['commerce','seo','crm','design','accessibility','security','testing','performance','reliability','devops','growth','analytics'], 'weekly', '09:00'),
  profile('design-quality', 'Design ve UX Kontrolü', 'Design system, responsive davranış, erişilebilirlik ve dönüşüm sürtünmelerini inceler.', 'design', ['design-system','accessibility','conversion-cro'], ['design','accessibility','cro'], 'weekly', '10:00'),
  profile('technical-seo', 'Teknik SEO Kontrolü', 'Indexlenebilirlik, metadata, canonical, sitemap, structured data ve iç link sinyallerini kontrol eder.', 'seo', ['technical-seo','content-merchandising','analytics-measurement'], ['seo','content','analytics'], 'weekly', '09:30'),
  profile('crm-lifecycle', 'CRM ve Lifecycle Kontrolü', 'Consent, event contract, segment, suppression ve lifecycle akışlarını değerlendirir.', 'crm', ['crm-lifecycle','privacy-consent','analytics-measurement'], ['crm','privacy','analytics'], 'weekly', '11:00'),
  profile('commerce-integrity', 'E-Ticaret Akış Kontrolü', 'Katalog, stok, sepet, checkout, sipariş, kargo, iptal ve iade bütünlüğünü kontrol eder.', 'commerce', ['commerce-architect','test-regression','debugging-reliability'], ['commerce','testing','reliability'], 'daily', '07:30'),
  profile('security', 'Güvenlik Kontrolü', 'Secret, auth, veri erişimi, güvensiz sink ve release güvenlik sinyallerini tarar.', 'security', ['application-security','privacy-consent','devops-release'], ['security','privacy','devops'], 'daily', '06:30'),
  profile('performance', 'Performans Kontrolü', 'Kaynak boyutu, render blocking, cache, görsel ve runtime performans sinyallerini ölçer.', 'performance', ['performance','design-system'], ['performance','design'], 'weekly', '08:30'),
  profile('test-regression', 'Test ve Regresyon Kontrolü', 'Kritik yolculukların otomasyon kanıtını, E2E kapsamını ve regresyon riskini inceler.', 'testing', ['test-regression','debugging-reliability'], ['testing','reliability'], 'daily', '08:00'),
  profile('accessibility', 'Erişilebilirlik Kontrolü', 'Semantik yapı, form etiketleri, focus ve klavye kullanım sinyallerini değerlendirir.', 'accessibility', ['accessibility','design-system'], ['accessibility','design'], 'weekly', '10:30'),
  profile('growth-campaign', 'Büyüme ve Kampanya Kontrolü', 'Kampanya hazırlığı, landing page, teklif, ölçüm ve medya uygunluğunu inceler.', 'growth', ['growth-marketing','paid-media','conversion-cro','content-merchandising','analytics-measurement'], ['growth','paid-media','cro','content','analytics'], 'weekly', '12:00'),
  profile('analytics', 'Analytics ve Ölçüm Kontrolü', 'Event contract, funnel, attribution, consent ve KPI ölçüm boşluklarını değerlendirir.', 'analytics', ['analytics-measurement','privacy-consent','growth-marketing'], ['analytics','privacy','growth'], 'weekly', '09:45'),
  profile('release-readiness', 'Release Hazırlık Kontrolü', 'Branch, test, güvenlik, operasyon ve rollback kanıtlarını release kapılarından geçirir.', 'release', ['devops-release','test-regression','application-security','commerce-architect'], ['devops','testing','security','commerce'], 'manual', '09:00')
]);

export function getAutomationProfile(id) {
  return AUTOMATION_PROFILES.find((item) => item.id === id) ?? AUTOMATION_PROFILES[0];
}

function profile(id, name, description, category, skillIds, domains, cadence, time) {
  const modules = {
    general: ['technical','security','performance','accessibility','testing','release'],
    design: ['visual-system','responsive','accessibility','conversion'],
    seo: ['indexability','metadata','structured-data','internal-links','content'],
    crm: ['consent','events','segments','lifecycle','deliverability'],
    commerce: ['catalog','stock','cart','checkout','orders','returns'],
    security: ['secrets','auth','data-access','headers','dependencies'],
    performance: ['core-web-vitals','assets','rendering','runtime'],
    testing: ['unit','integration','e2e','critical-journeys','regression'],
    accessibility: ['semantic','keyboard','forms','contrast'],
    growth: ['campaigns','landing-pages','offers','attribution'],
    analytics: ['events','funnel','attribution','consent','data-freshness'],
    release: ['branch','ci','tests','security','rollback']
  }[category] ?? [];
  return {
    id,
    name,
    description,
    category,
    modules,
    skillIds,
    domains,
    defaults: {
      cadence,
      time,
      minimumSeverity: category === 'security' || category === 'commerce' ? 'medium' : 'high',
      runAdvisory: ['growth','crm','seo','design','general'].includes(category),
      createCases: true,
      sendN8n: true,
      onlyNewFindings: false,
      scoreDropThreshold: 5,
      providerPreference: 'auto'
    }
  };
}
