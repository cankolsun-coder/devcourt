export async function buildRuntimeEvidence({ courtCase, project, plan, proposal = null, toolRegistry = null, allowExternalTools = false, onEvent = null, mode = 'discovery' } = {}) {
  if (mode === 'verification') return buildVerificationEvidence(proposal);
  const evidence = [];
  const requested = plan?.graph?.nodes?.filter((item) => item.type === 'agent') ?? [];

  for (const node of requested) {
    const role = node.agent;
    if (role === 'browser') {
      const urls = Array.isArray(courtCase.evidenceUrls) ? courtCase.evidenceUrls.slice(0, 8) : [];
      if (!urls.length) {
        evidence.push(evidenceItem('browser', 'not_applicable', 'browser', 'Vaka için gözlemlenecek HTTPS URL tanımlanmadı.'));
        continue;
      }
      if (!allowExternalTools) {
        evidence.push(evidenceItem('browser', 'blocked', 'browser', 'Dış web erişimi kullanıcı tarafından etkinleştirilmedi.'));
        continue;
      }
      for (const url of urls) {
        try {
          const usePlaywright = Boolean(courtCase.browserAutomation === true || Array.isArray(courtCase.browserSteps));
          const result = usePlaywright && toolRegistry?.get?.('browser.playwright')
            ? await toolRegistry.execute('browser.playwright', { url, steps: courtCase.browserSteps ?? [{ action: 'assert_title' }], capture: true, trace: true }, { allowExternalTools: true, onEvent })
            : await toolRegistry.execute('browser.fetch', { url }, { allowExternalTools: true, onEvent });
          evidence.push(evidenceItem('browser_page', result.ok !== false ? 'passed' : 'failed', 'browser', `${url} · browser ${usePlaywright ? 'automation' : 'fetch'} tamamlandı.`, { url, title: result.title ?? null, status: result.status ?? null, screenshot: result.screenshot ?? null, tracePath: result.tracePath ?? null, sample: String(result.text ?? '').slice(0, 2_000) }));
        } catch (error) {
          evidence.push(evidenceItem('browser_page', 'failed', 'browser', `${url} · ${error.message}`, { url }));
        }
      }
      continue;
    }

    if (role === 'analytics') {
      if (!allowExternalTools) {
        evidence.push(evidenceItem('ga4', 'blocked', 'analytics', 'GA4 dış erişimi kullanıcı tarafından etkinleştirilmedi.'));
        continue;
      }
      try {
        const result = await toolRegistry.execute('analytics.ga4_report', {
          dateRanges: courtCase.analyticsDateRanges ?? [{ startDate: '28daysAgo', endDate: 'today' }],
          dimensions: courtCase.analyticsDimensions ?? ['date'],
          metrics: courtCase.analyticsMetrics ?? ['sessions', 'totalUsers', 'conversions']
        }, { allowExternalTools: true, onEvent });
        evidence.push(evidenceItem('ga4', 'passed', 'analytics', `GA4 raporu alındı · ${result.rowCount ?? 0} satır.`, { rowCount: result.rowCount, dimensionHeaders: result.dimensionHeaders, metricHeaders: result.metricHeaders, rows: result.rows?.slice(0, 100) }));
      } catch (error) {
        evidence.push(evidenceItem('ga4', 'missing', 'analytics', error.message));
      }
      if (courtCase.searchConsoleQuery && toolRegistry?.get?.('search_console.query')) {
        try {
          const result = await toolRegistry.execute('search_console.query', courtCase.searchConsoleQuery, { allowExternalTools: true, onEvent });
          evidence.push(evidenceItem('search_console', 'passed', 'analytics', 'Google Search Console organik arama kanıtı alındı.', { rows: result.data?.rows?.slice?.(0, 100) ?? result.rows?.slice?.(0, 100) ?? [] }));
        } catch (error) {
          evidence.push(evidenceItem('search_console', 'missing', 'analytics', error.message));
        }
      }
      continue;
    }

    if (role === 'commerce_research') {
      const market = courtCase.marketObservation;
      if (!market) {
        evidence.push(evidenceItem('market_research', 'not_applicable', 'commerce_research', 'Vaka içinde ürün ve rakip teklif gözlemi bulunmuyor.'));
        continue;
      }
      try {
        const result = await toolRegistry.execute('commerce.market_analyze', market, { onEvent });
        evidence.push(evidenceItem('market_research', 'passed', 'commerce_research', `Pazar analizi tamamlandı · ${result.anomalies.length} anomali.`, result));
      } catch (error) {
        evidence.push(evidenceItem('market_research', 'failed', 'commerce_research', error.message));
      }
      if (courtCase.shopifyResource && toolRegistry?.get?.(`shopify.read_${courtCase.shopifyResource}`)) {
        try {
          const toolId = `shopify.read_${courtCase.shopifyResource}`;
          const result = await toolRegistry.execute(toolId, courtCase.shopifyQuery ?? {}, { allowExternalTools: true, onEvent });
          evidence.push(evidenceItem('shopify', 'passed', 'commerce_research', `Shopify ${courtCase.shopifyResource} verisi alındı.`, result));
        } catch (error) {
          evidence.push(evidenceItem('shopify', 'missing', 'commerce_research', error.message));
        }
      }
      continue;
    }

    if (role === 'payment_analytics') {
      try {
        if (!allowExternalTools) throw new Error('Dış ödeme analitiği erişimi etkin değil.');
        if (!toolRegistry?.get?.('iyzico.payment_report')) throw new Error('iyzico connector unavailable');
        const result = await toolRegistry.execute('iyzico.payment_report', courtCase.paymentQuery ?? {}, { allowExternalTools: true, onEvent });
        evidence.push(evidenceItem('iyzico', 'passed', 'payment_analytics', 'iyzico ödeme raporu kanıtı alındı.', result));
      } catch (error) {
        evidence.push(evidenceItem('iyzico', 'missing', 'payment_analytics', error.message));
      }
      continue;
    }

    if (role === 'crm') {
      try {
        if (!toolRegistry?.get?.('crm.read_summary') || !allowExternalTools) throw new Error(allowExternalTools ? 'CRM connector unavailable' : 'Dış CRM erişimi etkin değil.');
        const result = await toolRegistry.execute('crm.read_summary', { query: courtCase.crmQuery ?? {} }, { allowExternalTools: true, onEvent });
        evidence.push(evidenceItem('crm', 'passed', 'crm', 'CRM read-only kanıtı alındı.', result));
      } catch (error) {
        evidence.push(evidenceItem('crm', 'missing', 'crm', error.message));
      }
      if (courtCase.brevoResource && toolRegistry?.get?.(`brevo.read_${courtCase.brevoResource}`)) {
        try {
          const result = await toolRegistry.execute(`brevo.read_${courtCase.brevoResource}`, courtCase.brevoQuery ?? {}, { allowExternalTools: true, onEvent });
          evidence.push(evidenceItem('brevo', 'passed', 'crm', `Brevo ${courtCase.brevoResource} verisi alındı.`, result));
        } catch (error) {
          evidence.push(evidenceItem('brevo', 'missing', 'crm', error.message));
        }
      }
      continue;
    }

    if (role === 'marketing') {
      try {
        if (!toolRegistry?.get?.('marketing.read_campaigns') || !allowExternalTools) throw new Error(allowExternalTools ? 'Marketing connector unavailable' : 'Dış marketing erişimi etkin değil.');
        const result = await toolRegistry.execute('marketing.read_campaigns', { query: courtCase.marketingQuery ?? {} }, { allowExternalTools: true, onEvent });
        evidence.push(evidenceItem('marketing_campaigns', 'passed', 'marketing', 'Marketing read-only kampanya kanıtı alındı.', result));
      } catch (error) {
        evidence.push(evidenceItem('marketing', 'missing', 'marketing', error.message, { domain: courtCase.domain, skills: plan.selectedSkills }));
      }
      const nativeMarketing = [
        ['brevo.campaigns', 'Brevo', courtCase.brevoCampaignQuery ?? {}],
        ['google_ads.campaigns', 'Google Ads', courtCase.googleAdsQuery ?? {}],
        ['meta_ads.insights', 'Meta Ads', courtCase.metaAdsQuery ?? {}]
      ];
      for (const [toolId, label, args] of nativeMarketing) {
        if (!toolRegistry?.get?.(toolId)) continue;
        try {
          const result = await toolRegistry.execute(toolId, args, { allowExternalTools: true, onEvent });
          evidence.push(evidenceItem(toolId, 'passed', 'marketing', `${label} native kanıtı alındı.`, result));
        } catch (error) {
          evidence.push(evidenceItem(toolId, 'missing', 'marketing', `${label}: ${error.message}`));
        }
      }
    }
  }

  if (!requested.length) evidence.push(evidenceItem('cross_functional', 'not_applicable', 'planner', 'Bu vaka için ek dış kanıt ajanı gerekmiyor.'));
  return evidence;
}

export async function buildIndependentReview({ courtCase, proposal, reviewMode = 'deterministic', routeAiProvider = null, providerSettings = null, aiUsageStore = null, projectId = null, jobId = null } = {}) {
  const deterministic = deterministicReview(courtCase, proposal);
  if (reviewMode !== 'ai' || typeof routeAiProvider !== 'function') return deterministic;
  try {
    const decision = await routeAiProvider('auto', { mode: 'review', task: { courtCase, risk: courtCase.risk, domain: courtCase.domain, estimatedInputTokens: 6_000, sensitive: true }, settings: providerSettings });
    if (!decision.provider) return { ...deterministic, ai: { status: 'unavailable' } };
    const response = await decision.provider.advise({
      cwd: proposal.workspace?.rootPath,
      systemPrompt: 'You are DevCourt Independent Reviewer. Deterministic evidence is authoritative. Return structured advisory JSON only. Do not claim tests passed unless evidence says so. Write in Turkish.',
      prompt: `Review this controlled fix independently. Case: ${JSON.stringify({ id: courtCase.id, title: courtCase.title, risk: courtCase.risk, domain: courtCase.domain, acceptanceCriteria: courtCase.acceptanceCriteria })}\nProposal: ${JSON.stringify({ status: proposal.status, changes: proposal.changes, verification: proposal.verification, scope: proposal.scope, diff: summarizeDiff(proposal.diff) })}`,
      maxTurns: 4,
      effort: 'medium'
    });
    if (aiUsageStore) await aiUsageStore.record({ projectId, jobId, mode: 'review', provider: decision.provider.id, model: response.model, status: 'completed', selectedReason: decision.reasons?.join(' · ') ?? null, durationMs: response.durationMs, costUsd: response.costUsd, usage: response.usage, local: decision.provider.id.includes('local'), subscriptionMetered: decision.provider.id === 'claude_code_cli' });
    return { ...deterministic, ai: { status: 'completed', provider: decision.provider.id, model: response.model, summary: response.result?.executiveSummary ?? null, recommendations: response.result?.recommendations?.slice(0, 8) ?? [] } };
  } catch (error) {
    return { ...deterministic, ai: { status: 'failed', error: error.message } };
  }
}

export function buildCourtInput({ courtCase, proposal, review, evidence } = {}) {
  const tests = proposal?.verification ?? [];
  const commands = proposal?.verificationCommands ?? [];
  const hasCommand = (name) => commands.some((item) => String(item).includes(name));
  const passedCommand = (name) => tests.some((item) => String(item.command).includes(name) && item.success);
  const evidenceMap = [
    ['unit_tests', hasCommand('test') ? (passedCommand('test') ? 'passed' : 'failed') : 'missing'],
    ['integration_tests', hasCommand('integration') ? (passedCommand('integration') ? 'passed' : 'failed') : (['low', 'medium'].includes(courtCase.risk) ? 'not_applicable' : 'missing')],
    ['e2e_tests', hasCommand('e2e') || hasCommand('playwright') ? (tests.some((item) => item.success && (String(item.command).includes('e2e') || String(item.command).includes('playwright'))) ? 'passed' : 'failed') : (['low', 'medium'].includes(courtCase.risk) ? 'not_applicable' : 'missing')],
    ['security_scan', hasCommand('security') || hasCommand('semgrep') ? (tests.some((item) => item.success && (String(item.command).includes('security') || String(item.command).includes('semgrep'))) ? 'passed' : 'failed') : (['low', 'medium'].includes(courtCase.risk) ? 'not_applicable' : 'missing')],
    ['visual_diff', proposal?.diff?.files?.length ? 'passed' : 'missing'],
    ['diff_review', review?.decision === 'approve' || review?.decision === 'approve_with_notes' ? 'passed' : 'failed'],
    ['rollback_plan', proposal?.workspace?.retained === true ? 'passed' : 'missing'],
    ['human_test_record', 'missing'],
    ['post_deploy_plan', 'missing']
  ];
  return {
    changeRequest: { risk: courtCase.risk, files: proposal?.changes?.files ?? [], commands },
    findings: [{ id: courtCase.id, severity: courtCase.risk === 'critical' ? 'critical' : courtCase.risk === 'high' ? 'high' : 'medium', status: proposal?.status === 'evidence_ready' ? 'resolved' : 'open' }],
    evidence: evidenceMap.map(([type, status]) => ({ type, status })),
    prosecutorReviews: buildProsecutorReviews(courtCase, proposal, review),
    runtimeEvidence: evidence
  };
}

function deterministicReview(courtCase, proposal) {
  const issues = [];
  if (!proposal?.changes?.files?.length) issues.push({ code: 'NO_CHANGE', message: 'Repository agent değişiklik üretmedi.' });
  if (proposal?.scope?.accepted === false) issues.push(...(proposal.scope.blockers ?? []).map((item) => ({ code: item.code, message: item.message })));
  if ((proposal?.verification ?? []).some((item) => item.success === false)) issues.push({ code: 'VERIFICATION_FAILED', message: 'En az bir doğrulama komutu başarısız.' });
  if (courtCase.acceptanceCriteria?.length && !proposal?.agentReport) issues.push({ code: 'AGENT_REPORT_MISSING', message: 'Agent implementation report bulunamadı.' });
  const decision = issues.some((item) => ['NO_CHANGE', 'VERIFICATION_FAILED', 'DENIED_PATH', 'DENIED_COMMAND'].includes(item.code)) ? 'changes_required' : issues.length ? 'approve_with_notes' : 'approve';
  return { type: 'independent_review', decision, issues, checkedFiles: proposal?.changes?.files ?? [], verification: proposal?.verification ?? [], reviewedAt: new Date().toISOString(), method: 'deterministic' };
}

function buildProsecutorReviews(courtCase, proposal, review) {
  const roles = new Set(['correctness', 'regression']);
  if (courtCase.domain === 'commerce') roles.add('commerce');
  if (courtCase.domain === 'security' || courtCase.risk === 'high' || courtCase.risk === 'critical') roles.add('security');
  if (courtCase.domain === 'design') roles.add('design');
  const decision = review.decision === 'approve' ? 'approve' : review.decision === 'approve_with_notes' ? 'approve_with_notes' : 'changes_required';
  return [...roles].map((role) => ({ role, decision, summary: `Independent Reviewer sonucu: ${decision}.`, citedFindingIds: [courtCase.id] }));
}

function buildVerificationEvidence(proposal) {
  return [
    evidenceItem('verification', proposal?.status === 'evidence_ready' ? 'passed' : 'failed', 'verifier', proposal?.statement ?? 'Verification sonucu yok.', { commands: proposal?.verificationCommands ?? [], results: proposal?.verification ?? [] }),
    evidenceItem('diff', proposal?.changes?.count ? 'passed' : 'missing', 'verifier', `${proposal?.changes?.count ?? 0} dosya değişikliği tespit edildi.`, { files: proposal?.changes?.files ?? [], patch: proposal?.diff?.patch ?? '' })
  ];
}

function evidenceItem(type, status, agent, message, data = null) {
  return { id: `EVD-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`, type, status, agent, message, data, observedAt: new Date().toISOString() };
}

function summarizeDiff(diff) {
  return { files: diff?.files?.map((item) => ({ path: item.path, status: item.status, additions: item.additions, deletions: item.deletions })) ?? [], patch: String(diff?.patch ?? '').slice(0, 12_000) };
}

export function summarizeExecution(execution) {
  return {
    id: execution?.id,
    status: execution?.status,
    phase: execution?.phase,
    caseId: execution?.caseId,
    branch: execution?.branch,
    provider: execution?.routing?.selectedProvider ?? execution?.proposal?.provider ?? null,
    changedFiles: execution?.proposal?.changes?.count ?? 0,
    court: execution?.court?.status ?? null,
    approval: execution?.approval?.decision ?? null,
    delivery: execution?.delivery?.pullRequest?.url ?? execution?.delivery?.provider ?? null
  };
}
