const ROLE_DOMAINS = Object.freeze({
  correctness: ['quality', 'debugging'],
  commerce: ['commerce'],
  security: ['security'],
  design: ['design'],
  accessibility: ['accessibility'],
  seo: ['seo'],
  regression: ['testing', 'quality'],
  performance: ['performance'],
  operations: ['operations'],
  crm: ['crm']
});

export function prosecuteAudit(report, roles = Object.keys(ROLE_DOMAINS)) {
  return roles.map((role) => reviewRole(role, report));
}

function reviewRole(role, report) {
  const domains = ROLE_DOMAINS[role] ?? [];
  const findings = report.findings.filter((item) => domains.includes(item.domain) && item.status !== 'resolved');
  const critical = findings.filter((item) => item.severity === 'critical');
  const high = findings.filter((item) => item.severity === 'high');
  const medium = findings.filter((item) => item.severity === 'medium');
  const decision = critical.length ? 'reject' : high.length ? 'changes_required' : medium.length ? 'approve_with_notes' : 'approve';
  return {
    role,
    domains,
    decision,
    findingCount: findings.length,
    critical: critical.length,
    high: high.length,
    medium: medium.length,
    summary: summary(role, decision, findings),
    citedFindingIds: findings.slice(0, 30).map((item) => item.id)
  };
}

function summary(role, decision, findings) {
  if (!findings.length) return `${role} savcısı kendi alanında açık bulgu tespit etmedi.`;
  const prefix = {
    reject: 'Kritik bulgular nedeniyle sistem hazır kabul edilemez.',
    changes_required: 'Yüksek öncelikli düzeltmeler tamamlanmalıdır.',
    approve_with_notes: 'Temel yapı kabul edilebilir; orta öncelikli iyileştirmeler bulunuyor.',
    approve: 'Alan denetimi temiz.'
  }[decision];
  return `${prefix} İncelenen bulgu sayısı: ${findings.length}.`;
}
