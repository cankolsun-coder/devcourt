export const SKILL_REGISTRY = Object.freeze([
  skill('commerce', 'E-Ticaret Operasyonları', 'Sepet, checkout, ödeme, sipariş, stok, kargo, iade ve kampanya yaşam döngülerini ölçer.', ['commerce'], ['catalog', 'cart', 'checkout', 'orders', 'inventory', 'shipping', 'returns', 'campaigns']),
  skill('seo', 'Teknik SEO', 'Başlıklar, meta açıklamaları, canonical, robots, sitemap, yapılandırılmış veri ve iç bağlantıları denetler.', ['seo'], []),
  skill('crm', 'CRM ve Lifecycle', 'Müşteri olayları, izin, segment, transactional iletişim, unsubscribe ve suppression sinyallerini denetler.', ['crm'], ['crm', 'email', 'analytics']),
  skill('design', 'Design System ve UI', 'Responsive davranış, tasarım tokenları, tutarlı component sinyalleri ve bozuk etkileşimleri ölçer.', ['design'], []),
  skill('accessibility', 'Erişilebilirlik', 'Dil, alt metin, form etiketi, klavye odağı, landmark ve semantic HTML sinyallerini denetler.', ['accessibility'], []),
  skill('security', 'Uygulama Güvenliği', 'Secret, CSP, tehlikeli DOM API, yetki anahtarı ve hassas veri sızıntısı sinyallerini tarar.', ['security'], ['auth']),
  skill('testing', 'Test ve Regresyon', 'Unit, integration, browser E2E, kritik yolculuk ve regresyon kanıtlarının yeterliliğini ölçer.', ['testing'], []),
  skill('performance', 'Web Performansı', 'Büyük kaynaklar, render-blocking scriptler, görsel boyutları, lazy loading ve bundle sinyallerini denetler.', ['performance'], []),
  skill('debugging', 'Hata Ayıklama ve Dayanıklılık', 'TODO/FIXME, debug log, tehlikeli hata yutma ve gözlemlenebilirlik eksiklerini tarar.', ['debugging', 'quality'], ['observability']),
  skill('operations', 'DevOps ve Release', 'CI, lockfile, runbook, rollback, ortam ayrımı ve release güvenliği sinyallerini denetler.', ['operations'], [])
]);

export function assessSkills(report, enabledSkills = SKILL_REGISTRY.map((item) => item.id)) {
  const enabled = new Set(enabledSkills);
  const dimensions = report.scorecard?.dimensions ?? {};
  return SKILL_REGISTRY.map((entry) => {
    const findings = report.findings.filter((finding) => entry.domains.includes(finding.domain));
    const scores = entry.domains.map((domain) => dimensions[domain]).filter(Number.isFinite);
    const score = scores.length ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length) : 100;
    const critical = findings.filter((item) => item.severity === 'critical').length;
    const high = findings.filter((item) => item.severity === 'high').length;
    const status = !enabled.has(entry.id) ? 'disabled' : critical ? 'blocked' : high ? 'needs_attention' : score < 85 ? 'improve' : 'healthy';
    return {
      ...entry,
      enabled: enabled.has(entry.id),
      score,
      status,
      findingCount: findings.length,
      critical,
      high,
      evidenceFiles: [...new Set(findings.map((item) => item.file).filter(Boolean))].slice(0, 10),
      findingCodes: [...new Set(findings.map((item) => item.code))].slice(0, 20)
    };
  });
}

function skill(id, name, description, domains, capabilities) {
  return { id, name, description, domains, capabilities, version: '1.0.0', provider: 'deterministic-core' };
}
