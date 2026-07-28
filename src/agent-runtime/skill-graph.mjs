const DOMAIN_SKILLS = Object.freeze({
  seo: ['technical-seo', 'content-merchandising', 'analytics-measurement'],
  design: ['design-system', 'accessibility', 'conversion-cro'],
  commerce: ['commerce-architect', 'conversion-cro', 'analytics-measurement'],
  crm: ['crm-lifecycle', 'privacy-consent', 'analytics-measurement'],
  growth: ['growth-marketing', 'paid-media', 'conversion-cro', 'analytics-measurement'],
  paid_media: ['paid-media', 'growth-marketing', 'analytics-measurement'],
  analytics: ['analytics-measurement', 'privacy-consent'],
  security: ['application-security', 'privacy-consent', 'devops-release'],
  performance: ['performance', 'design-system'],
  testing: ['test-regression', 'debugging-reliability'],
  reliability: ['debugging-reliability', 'devops-release'],
  operations: ['devops-release', 'debugging-reliability']
});

const DOMAIN_AGENTS = Object.freeze({
  seo: ['analytics', 'browser', 'marketing'],
  design: ['browser', 'marketing'],
  commerce: ['commerce_research', 'payment_analytics', 'analytics', 'marketing', 'browser'],
  crm: ['crm', 'analytics', 'marketing'],
  growth: ['marketing', 'analytics', 'commerce_research', 'browser'],
  paid_media: ['marketing', 'analytics', 'browser'],
  analytics: ['analytics', 'marketing'],
  security: [],
  performance: ['browser', 'analytics'],
  testing: [],
  reliability: [],
  operations: []
});

export function buildSkillGraph({ courtCase = {}, skillPacks = [], integrations = {}, policy = {} } = {}) {
  const domain = String(courtCase.domain ?? 'general');
  const enabled = new Set((skillPacks ?? []).filter((item) => item.enabled !== false).map((item) => item.id));
  const preferredSkills = DOMAIN_SKILLS[domain] ?? [];
  const selectedSkills = (skillPacks ?? [])
    .filter((item) => enabled.has(item.id))
    .filter((item) => item.modes?.includes?.('fix') || item.modes?.includes?.('advisory') || item.modes?.includes?.('audit'))
    .filter((item) => preferredSkills.includes(item.id) || item.domains?.includes?.(domain))
    .slice(0, 8);

  const nodes = [
    node('intake', 'case', 'planner', 'Vakanın kimliği, branch ve commit bağlamı doğrulanıyor.', []),
    node('repository-context', 'evidence', 'planner', 'Repository kapsamı ve etkilenen dosyalar belirleniyor.', ['intake'])
  ];

  const evidenceAgents = [...new Set(DOMAIN_AGENTS[domain] ?? [])];
  for (const role of evidenceAgents) {
    const available = roleAvailable(role, integrations);
    nodes.push(node(`agent:${role}`, 'agent', role, available ? `${role} kanıt ajanı çalıştırılabilir.` : `${role} için connector yapılandırılmadı; ajan gözlemsel olarak atlanacak.`, ['repository-context'], { available }));
  }

  for (const skill of selectedSkills) {
    nodes.push(node(`skill:${skill.id}`, 'skill', skill.id, `${skill.displayName} uzmanlığı execution context'e bağlanıyor.`, ['repository-context'], { version: skill.version, domains: skill.domains }));
  }

  const evidenceIds = nodes.filter((item) => item.type === 'agent' || item.type === 'skill').map((item) => item.id);
  nodes.push(node('repository-agent', 'execution', 'repository', 'İzole workspace üzerinde kontrollü değişiklik üretimi.', evidenceIds.length ? evidenceIds : ['repository-context']));
  nodes.push(node('verification', 'verification', 'verifier', 'Diff, policy ve test kanıtları doğrulanıyor.', ['repository-agent']));
  nodes.push(node('independent-review', 'review', 'reviewer', 'Repository agent çıktısı bağımsız olarak inceleniyor.', ['verification']));
  nodes.push(node('court', 'governance', 'court', 'Policy + evidence + reviewer kararları birleştiriliyor.', ['independent-review']));

  const humanRequired = ['high', 'critical'].includes(courtCase.risk) || Boolean(courtCase.protectedDomain) || policy?.humanApprovalRisks?.includes?.(courtCase.risk);
  if (humanRequired) nodes.push(node('human-approval', 'approval', 'court', 'İnsan onayı olmadan teslimat yapılamaz.', ['court']));
  nodes.push(node('delivery', 'delivery', 'delivery', 'GitHub PR veya yerel patch artifact oluşturuluyor.', [humanRequired ? 'human-approval' : 'court']));
  nodes.push(node('completed', 'terminal', 'runtime', 'Execution tamamlandı ve teslimat kanıtı kaydedildi.', ['delivery']));

  const edges = [];
  for (const item of nodes) for (const dependency of item.dependsOn) edges.push({ from: dependency, to: item.id });
  const groups = topologicalGroups(nodes);

  return {
    version: 1,
    domain,
    caseId: courtCase.id ?? null,
    selectedSkills: selectedSkills.map((item) => ({ id: item.id, name: item.displayName, version: item.version })),
    agents: evidenceAgents,
    humanApprovalRequired: humanRequired,
    nodes,
    edges,
    executionGroups: groups
  };
}

export function buildRuntimePlan({ courtCase, project, skillPacks, integrations, policy } = {}) {
  const graph = buildSkillGraph({ courtCase, skillPacks, integrations, policy });
  return {
    id: `PLAN-${courtCase.id ?? 'CASE'}`,
    createdAt: new Date().toISOString(),
    project: { id: project?.id ?? null, name: project?.name ?? null, kind: project?.kind ?? null, branch: project?.ref ?? null, targetBranch: project?.targetBranch ?? null },
    case: { id: courtCase?.id ?? null, title: courtCase?.title ?? null, domain: courtCase?.domain ?? null, risk: courtCase?.risk ?? null, priority: courtCase?.priority ?? null, affectedFiles: courtCase?.affectedFiles ?? [] },
    graph,
    safety: {
      sourceBranchImmutable: true,
      productionMutation: false,
      humanApprovalRequired: graph.humanApprovalRequired,
      automaticMerge: false,
      externalWrites: false
    }
  };
}

function node(id, type, agent, description, dependsOn, metadata = {}) {
  return { id, type, agent, description, dependsOn, metadata, status: 'pending' };
}

function roleAvailable(role, integrations) {
  if (role === 'analytics') return integrations?.ga4?.configured === true;
  if (role === 'browser') return integrations?.browser !== false;
  if (role === 'commerce_research') return integrations?.market !== false || integrations?.native?.shopify?.configured === true;
  if (role === 'payment_analytics') return integrations?.native?.iyzico?.configured === true;
  if (role === 'crm') return integrations?.crm === true;
  if (role === 'marketing') return true;
  return true;
}

function topologicalGroups(nodes) {
  const remaining = new Map(nodes.map((item) => [item.id, new Set(item.dependsOn)]));
  const groups = [];
  while (remaining.size) {
    const ready = [...remaining.entries()].filter(([, deps]) => [...deps].every((dep) => !remaining.has(dep))).map(([id]) => id);
    if (!ready.length) throw new Error('Skill graph contains a cycle');
    groups.push(ready);
    for (const id of ready) remaining.delete(id);
  }
  return groups;
}
