import { planTaskContext, summarizeContextPlan } from './context-planner.mjs';
const RISK_RANK = { low: 1, medium: 2, high: 3, critical: 4 };

export function buildTaskProfile(input = {}) {
  const courtCase = input.courtCase ?? {};
  const affectedFilePaths = Array.isArray(courtCase.affectedFiles) ? courtCase.affectedFiles.filter(Boolean).map(String) : [];
  const affectedFiles = affectedFilePaths.length;
  const risk = normalizeRisk(input.risk ?? courtCase.risk);
  const domain = String(input.domain ?? courtCase.domain ?? 'general');
  const protectedDomain = courtCase.protectedDomain === true || ['payment', 'checkout', 'inventory', 'auth', 'security', 'crm', 'campaigns', 'database'].includes(domain);
  const complexityScore = Math.min(100,
    20 + affectedFiles * 8 + RISK_RANK[risk] * 12 + (protectedDomain ? 18 : 0) + (input.mode === 'fix' ? 10 : 0)
  );
  return {
    mode: input.mode === 'fix' ? 'fix' : 'advisory',
    domain,
    risk,
    priority: courtCase.priority ?? input.priority ?? 'P2',
    affectedFiles,
    affectedFilePaths,
    estimatedInputTokens: Math.max(2_000, Number(input.estimatedInputTokens) || 6_000 + affectedFiles * 900),
    requiresToolCalling: input.requiresToolCalling ?? input.mode === 'fix',
    requiresStructuredOutput: input.requiresStructuredOutput !== false,
    sensitive: input.sensitive ?? protectedDomain,
    protectedDomain,
    complexityScore,
    qualityNeed: complexityScore >= 72 ? 'frontier' : complexityScore >= 42 ? 'strong' : 'standard'
  };
}

export function routeAiTask({ task, entries, settings, usageSummary = null, preferred = 'auto' }) {
  const profile = buildTaskProfile(task);
  const candidates = [];
  const fallbackReasons = [];
  const providerSettings = { ...(settings?.providers ?? {}), ...Object.fromEntries((settings?.customProviders ?? []).map((item) => [item.id, item])) };

  for (const entry of entries) {
    const status = entry.status ?? {};
    const config = providerSettings[entry.provider.id] ?? {};
    const contextPlan = planTaskContext({ profile, status, config });
    const rejection = rejectReason({ status, config, profile, settings, usageSummary, contextPlan });
    if (rejection) {
      fallbackReasons.push({ provider: entry.provider.id, reason: rejection, contextPlan: summarizeContextPlan(contextPlan) });
      continue;
    }
    const score = scoreCandidate({ status, config, profile, routing: settings?.routing, contextPlan });
    candidates.push({ entry, score, contextPlan, reasons: explainScore({ status, config, profile, score, contextPlan }) });
  }

  if (preferred && preferred !== 'auto') {
    const manual = candidates.find((item) => item.entry.provider.id === preferred);
    if (!manual) {
      const detail = fallbackReasons.find((item) => item.provider === preferred)?.reason ?? 'provider is unavailable';
      throw new Error(`Requested AI provider cannot run this task: ${preferred} (${detail})`);
    }
    return decision(manual, profile, candidates, fallbackReasons, 'manual_override');
  }

  candidates.sort((a, b) => b.score - a.score || Number(a.entry.status?.latencyMs ?? 999999) - Number(b.entry.status?.latencyMs ?? 999999));
  const selected = candidates[0] ?? null;
  if (!selected) return { provider: null, profile, selectedProviderId: null, reason: 'No enabled provider satisfies task policy', candidates: [], rejected: fallbackReasons };
  return decision(selected, profile, candidates, fallbackReasons, 'automatic_policy');
}

function rejectReason({ status, config, profile, settings, usageSummary, contextPlan }) {
  if (config.enabled !== true) return 'disabled by user';
  if (status.available !== true || status.authenticated !== true || status.ready === false) return status.message || 'not ready';
  if (!supports(status, profile.mode)) return `does not support ${profile.mode}`;
  if (Array.isArray(config.allowModes) && !config.allowModes.includes(profile.mode)) return `${profile.mode} disabled by provider policy`;
  if (RISK_RANK[profile.risk] > RISK_RANK[normalizeRisk(config.maxRisk)]) return `task risk ${profile.risk} exceeds provider limit ${config.maxRisk}`;
  if (contextPlan?.mode === 'unsupported') return `context plan unavailable (${contextPlan.estimatedTokens} estimated / ${contextPlan.usableTokens} usable tokens)`;
  const isCloud = status.local !== true;
  if (isCloud && settings?.routing?.requireManualCloudEnable !== false && config.enabled !== true) return 'cloud provider requires explicit enable';
  if (isCloud && profile.sensitive && settings?.routing?.preferLocalForSensitiveCode !== false && settings?.routing?.cloudFallbackEnabled !== true) return 'sensitive task is restricted to local providers';
  const dailySpend = usageSummary?.todayByProvider?.[status.id]?.costUsd ?? 0;
  const monthlySpend = usageSummary?.monthByProvider?.[status.id]?.costUsd ?? usageSummary?.byProvider?.[status.id]?.costUsd ?? 0;
  if (Number(config.dailyBudgetUsd) > 0 && dailySpend >= Number(config.dailyBudgetUsd)) return 'daily budget exhausted';
  if (Number(config.monthlyBudgetUsd) > 0 && monthlySpend >= Number(config.monthlyBudgetUsd)) return 'monthly budget exhausted';
  return null;
}

function scoreCandidate({ status, config, profile, routing, contextPlan }) {
  let score = Number(status.qualityTier ?? config.qualityTier ?? (status.local ? 68 : 92));
  const strategy = routing?.strategy ?? 'balanced';
  if (status.local) {
    score += strategy === 'local_first' ? 35 : strategy === 'cost_first' ? 30 : strategy === 'balanced' ? 14 : 0;
    if (profile.sensitive) score += 22;
  } else {
    score += strategy === 'quality_first' ? 30 : strategy === 'balanced' ? 12 : 0;
    if (profile.qualityNeed === 'frontier') score += 20;
  }
  if (profile.mode === 'fix' && status.capabilities?.includes('controlled_fix')) score += 12;
  if (profile.requiresToolCalling && status.capabilities?.includes('tool_calling')) score += 12;
  if (profile.requiresStructuredOutput && status.capabilities?.includes('structured_output')) score += 8;
  const context = Number(status.contextWindow ?? config.contextWindow ?? 32_768);
  if (contextPlan?.mode === 'single') score += 8;
  if (contextPlan?.mode === 'batched_fix') score += 3 - Math.min(12, Math.max(0, contextPlan.batchCount - 1));
  if (contextPlan?.mode === 'compressed_advisory') score += 2;
  if (context >= Math.min(profile.estimatedInputTokens, contextPlan?.usableTokens ?? profile.estimatedInputTokens) * 1.2) score += 4;
  if (profile.risk === 'critical' && !status.local) score += 12;
  if (profile.complexityScore < 45 && status.local) score += 12;
  score -= Math.min(20, Number(status.latencyMs ?? 0) / 500);
  score -= Number(config.priority ?? 100) / 20;
  return Math.round(score * 100) / 100;
}

function explainScore({ status, profile, score, contextPlan }) {
  const reasons = [];
  reasons.push(status.local ? 'Yerel ve tokensız çalışır' : 'Bulut kalite katmanı');
  if (profile.sensitive && status.local) reasons.push('Hassas kod yerelde kalır');
  if (profile.mode === 'fix' && status.capabilities?.includes('controlled_fix')) reasons.push('Kontrollü kod düzeltmesini destekler');
  if (profile.qualityNeed === 'frontier' && !status.local) reasons.push('Karmaşık görev için daha yüksek muhakeme kalitesi');
  if (contextPlan?.mode === 'batched_fix') reasons.push(`${contextPlan.batchCount} güvenli batch ile çalışacak`);
  if (contextPlan?.mode === 'compressed_advisory') reasons.push('Kanıt özeti context bütçesine sıkıştırılacak');
  if (Number.isFinite(status.latencyMs)) reasons.push(`Sağlık kontrolü ${status.latencyMs} ms`);
  reasons.push(`Yönlendirme skoru ${score}`);
  return reasons;
}

function decision(selected, profile, candidates, rejected, reason) {
  return {
    provider: selected.entry.provider,
    profile,
    selectedProviderId: selected.entry.provider.id,
    selectedModel: selected.entry.status?.model ?? null,
    score: selected.score,
    reason,
    reasons: selected.reasons,
    candidates: candidates.map((item) => ({ provider: item.entry.provider.id, model: item.entry.status?.model ?? null, score: item.score, reasons: item.reasons, executionPlan: summarizeContextPlan(item.contextPlan) })),
    rejected,
    executionPlan: summarizeContextPlan(selected.contextPlan),
    contextPlan: selected.contextPlan
  };
}

function supports(status, mode) {
  const caps = Array.isArray(status.capabilities) ? status.capabilities : [];
  if (!caps.length) return true;
  return mode === 'fix' ? caps.includes('controlled_fix') || caps.includes('fix') : caps.includes('advisory');
}
function normalizeRisk(value) { return ['low', 'medium', 'high', 'critical'].includes(value) ? value : 'medium'; }
