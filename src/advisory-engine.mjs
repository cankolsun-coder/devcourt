import { randomUUID } from 'node:crypto';
import { routeAiProvider } from './providers/ai-provider-registry.mjs';
import { summarizeOpportunityPortfolio } from './opportunity-engine.mjs';

export async function runProjectAdvisory({ project, rootPath, run, skillPacks, providerPreference = 'auto', provider: suppliedProvider = undefined, providerSettings = null, usageSummary = null, usageStore = null, jobId = null, onProgress = null, store = null, ledger = null }) {
  if (!run) throw new Error('An audit run is required before advisory analysis');
  const id = `ADV-${randomUUID()}`; const startedAt = new Date().toISOString();
  const selectedSkills = selectSkills(skillPacks, run);
  await onProgress?.('provider_routing', 'Göreve uygun AI sağlayıcısı seçiliyor.', 28);
  const routingDecision = suppliedProvider === undefined ? await routeAiProvider(providerPreference, { mode: 'advisory', task: { domain: 'strategy', risk: 'medium', estimatedInputTokens: estimateAdvisoryTokens(run), sensitive: true }, settings: providerSettings, usageSummary }) : null;
  const provider = suppliedProvider === undefined ? routingDecision.provider : suppliedProvider;
  const base = {
    id, projectId: project.id, projectName: project.name, sourceRunId: run.id, startedAt,
    status: provider ? 'running' : 'deterministic_only', provider: provider?.id ?? 'deterministic_core',
    routingDecision: routingDecision ? publicRoutingDecision(routingDecision) : null,
    selectedSkills: selectedSkills.map((item) => item.id), opportunitySummary: summarizeOpportunityPortfolio(run.opportunities ?? [])
  };
  if (ledger) await ledger.append({ type: 'advisory.started', actor: provider?.id ?? 'deterministic-core', caseId: id, payload: { projectId: project.id, sourceRunId: run.id, skills: base.selectedSkills } });

  let result;
  if (!provider) {
    await onProgress?.('deterministic_advisory', 'Etkin AI sağlayıcısı bulunmadı; deterministik öneriler hazırlanıyor.', 55);
    result = deterministicAdvisory(run);
  } else {
    await onProgress?.('ai_inference', `${provider.name ?? provider.id} uzman analizini çalıştırıyor.`, 48);
    const response = await provider.advise({
      cwd: rootPath,
      prompt: buildPrompt({ project, run, selectedSkills, contextPlan: routingDecision?.contextPlan }),
      systemPrompt: buildSystemPrompt(selectedSkills),
      maxTurns: Math.min(18, 4 + selectedSkills.length), effort: 'high'
    });
    result = normalizeAdvisory(response.result, run);
    base.providerMetadata = { model: response.model, durationMs: response.durationMs, costUsd: response.costUsd, turns: response.turns, sessionId: response.sessionId, usage: response.usage ?? null };
    if (usageStore) await usageStore.record({ projectId: project.id, jobId, mode: 'advisory', provider: provider.id, model: response.model, status: 'completed', selectedReason: routingDecision?.reasons?.join(' · ') ?? null, fallbackChain: routingDecision?.candidates?.map((item) => item.provider) ?? [], durationMs: response.durationMs, costUsd: response.costUsd, usage: response.usage, local: routingDecision?.candidates?.find((item) => item.provider === provider.id)?.local === true, subscriptionMetered: provider.id === 'claude_code_cli' });
  }

  await onProgress?.('advisory_normalization', 'Öneriler, yol haritası ve başarı metrikleri doğrulanıyor.', 88);
  const advisory = { ...base, status: 'completed', completedAt: new Date().toISOString(), result };
  if (store) await store.save(advisory);
  if (ledger) await ledger.append({ type: 'advisory.completed', actor: advisory.provider, caseId: id, payload: { recommendations: result.recommendations.length, roadmapItems: result.roadmap.reduce((sum, item) => sum + item.items.length, 0) } });
  return advisory;
}

export function deterministicAdvisory(run) {
  const opportunities = run.opportunities ?? [];
  return {
    executiveSummary: run.verdict?.statement ?? 'Repository audit tamamlandı.',
    recommendations: opportunities.slice(0, 20).map((item) => ({
      title: item.title, domain: item.domain, classification: item.classification, why: item.rationale,
      impact: item.impact, effort: item.effort, confidence: item.confidence, risk: item.risk,
      evidence: item.evidence.map((entry) => `${entry.code}${entry.file ? ` · ${entry.file}` : ''}`),
      actions: [item.nextAction], successMetrics: item.successMetrics, requiresHumanApproval: item.requiresHumanApproval,
      sourceOpportunityId: item.id, priority: item.priority, priorityScore: item.priorityScore
    })),
    roadmap: roadmap(opportunities),
    assumptions: ['AI provider yapılandırılmadığı için öneriler deterministik audit ve DevCourt playbook kurallarıyla üretildi.']
  };
}

function selectSkills(skillPacks, run) {
  const domains = new Set((run.report?.findings ?? []).map((item) => item.domain));
  return (skillPacks ?? []).filter((item) => item.enabled && (item.domains.length === 0 || item.domains.some((domain) => domains.has(domain)) || ['product-strategy','growth-marketing','analytics-measurement'].includes(item.id))).slice(0, 10);
}

function buildSystemPrompt(skills) {
  return `You are DevCourt's evidence-led advisory council. You do not merely list defects. You distinguish: verified defect, missing foundational capability, growth opportunity, experiment, governance risk, and strategic recommendation.\n\nRules:\n- Cite repository evidence and audit finding codes.\n- Never invent traffic, revenue, conversion, customer, legal, security or campaign data.\n- State assumptions explicitly.\n- Recommendations must contain impact, effort, confidence, risk, actions, success metrics and whether human approval is required.\n- Do not edit files in advisory mode.\n- Deterministic audit gates outrank model opinion.\n- Write in Turkish.\n\nLoaded skill instructions:\n${skills.map((skill) => `\n## ${skill.displayName}\n${truncate(skill.instructions, 6_000)}`).join('\n')}`;
}

function buildPrompt({ project, run, selectedSkills, contextPlan = null }) {
  const target = Number(contextPlan?.compressionTargetTokens ?? contextPlan?.usableTokens ?? 18_000);
  const findingLimit = Math.max(12, Math.min(80, Math.floor(target / 180)));
  const opportunityLimit = Math.max(8, Math.min(30, Math.floor(target / 360)));
  const backlogLimit = Math.max(10, Math.min(30, Math.floor(target / 300)));
  const compactFindings = prioritizeFindings(run.report?.findings ?? []).slice(0, findingLimit).map((item) => ({ code: item.code, severity: item.severity, domain: item.domain, file: item.file, message: item.message }));
  const compactOpportunities = (run.opportunities ?? []).slice().sort((a,b)=>(b.priorityScore??0)-(a.priorityScore??0)).slice(0, opportunityLimit).map((item) => ({ id: item.id, domain: item.domain, title: item.title, classification: item.classification, priority: item.priority, impact: item.impact, effort: item.effort, confidence: item.confidence, evidence: item.evidence.map((entry) => entry.code), successMetrics: item.successMetrics }));
  return `COSMOSKIN/connected project advisory analysis. Return only the requested JSON structure.\n\nProject:\n${JSON.stringify({ id: project.id, name: project.name, vertical: project.vertical, mode: project.mode }, null, 2)}\n\nAudit summary:\n${JSON.stringify({ scorecard: run.report?.scorecard, summary: run.report?.summary, verdict: run.verdict, capabilities: run.report?.inventory, backlog: run.backlog?.slice(0, backlogLimit), findings: compactFindings, opportunities: compactOpportunities, skills: selectedSkills.map((item) => item.id) }, null, 2)}\n\nProduce an executive summary, prioritized cross-functional recommendations, a 0-30 / 31-60 / 61-90 day roadmap, and assumptions.`;
}

function normalizeAdvisory(value, run) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.recommendations)) return deterministicAdvisory(run);
  return {
    executiveSummary: String(value.executiveSummary ?? run.verdict?.statement ?? ''),
    recommendations: value.recommendations.slice(0, 40).map((item) => ({
      title: text(item.title), domain: text(item.domain), classification: text(item.classification), why: text(item.why),
      impact: bounded(item.impact, 1, 5, 3), effort: bounded(item.effort, 1, 5, 3), confidence: bounded(item.confidence, 0, 100, 60),
      risk: text(item.risk || 'medium'), evidence: strings(item.evidence, 20), actions: strings(item.actions, 12),
      successMetrics: strings(item.successMetrics, 12), requiresHumanApproval: item.requiresHumanApproval !== false
    })).filter((item) => item.title),
    roadmap: Array.isArray(value.roadmap) ? value.roadmap.slice(0, 6).map((item) => ({ horizon: text(item.horizon), items: strings(item.items, 20) })) : [],
    assumptions: strings(value.assumptions, 20)
  };
}

function roadmap(opportunities) {
  const sorted = [...opportunities].sort((a, b) => b.priorityScore - a.priorityScore);
  return [
    { horizon: '0-30 gün', items: sorted.filter((item) => item.kind === 'risk' || item.kind === 'foundation' || item.priority === 'P1').slice(0, 8).map((item) => item.title) },
    { horizon: '31-60 gün', items: sorted.filter((item) => item.kind === 'capability' || item.kind === 'quality' || item.kind === 'reliability').slice(0, 8).map((item) => item.title) },
    { horizon: '61-90 gün', items: sorted.filter((item) => ['growth','experiment','strategy'].includes(item.kind)).slice(0, 8).map((item) => item.title) }
  ];
}
function text(value) { return typeof value === 'string' ? value.trim().slice(0, 4_000) : ''; }
function strings(value, limit) { return (Array.isArray(value) ? value : []).map(text).filter(Boolean).slice(0, limit); }
function bounded(value, min, max, fallback) { const n = Number(value); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback; }
function truncate(value, limit) { const text = String(value ?? ''); return text.length > limit ? `${text.slice(0, limit)}\n[truncated]` : text; }

function prioritizeFindings(findings) {
  const rank = { critical: 4, high: 3, medium: 2, low: 1 };
  return [...findings].sort((a,b)=>(rank[b.severity]??0)-(rank[a.severity]??0) || String(a.domain??'').localeCompare(String(b.domain??'')));
}

function estimateAdvisoryTokens(run) { return 6_000 + (run.report?.findings?.length ?? 0) * 120 + (run.opportunities?.length ?? 0) * 180; }
function publicRoutingDecision(value) { return value ? { selectedProviderId: value.selectedProviderId, selectedModel: value.selectedModel, score: value.score, reason: value.reason, reasons: value.reasons, profile: value.profile, candidates: value.candidates, rejected: value.rejected, executionPlan: value.executionPlan ?? null } : null; }
