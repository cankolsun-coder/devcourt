import { randomUUID } from 'node:crypto';
import { buildSkillGraph, buildRuntimePlan } from './skill-graph.mjs';
import { buildRuntimeEvidence, buildIndependentReview, buildCourtInput, summarizeExecution } from './runtime-analysis.mjs';
import { AGENT_RUNTIME_VERSION, runtimeStatusForPhase } from './contracts.mjs';
import { saveCheckpoint } from './checkpoint-store.mjs';
import { createControlledFixProposal } from '../fix-orchestrator.mjs';
import { judgeCase } from '../court-engine.mjs';
import { rewindWorkspace } from '../rewind-engine.mjs';
import { routeAiProvider } from '../providers/ai-provider-registry.mjs';
import { publicProviderSettings } from '../providers/provider-settings-store.mjs';

export class AgentRuntime {
  constructor({
    executionStore,
    jobManager,
    ledger,
    caseStore,
    skillRegistry,
    providerSettingsStore,
    aiUsageStore,
    toolRegistry,
    materializeProject,
    catalogForProject,
    loadPolicy,
    workspacesRoot,
    appRoot,
    platformStore,
    deliveryService,
    artifactStore = null,
    integrationsProvider = async () => ({}),
    notifyIntegration = null
  } = {}) {
    this.executionStore = executionStore;
    this.jobManager = jobManager;
    this.ledger = ledger;
    this.caseStore = caseStore;
    this.skillRegistry = skillRegistry;
    this.providerSettingsStore = providerSettingsStore;
    this.aiUsageStore = aiUsageStore;
    this.toolRegistry = toolRegistry;
    this.materializeProject = materializeProject;
    this.catalogForProject = catalogForProject;
    this.loadPolicy = loadPolicy;
    this.workspacesRoot = workspacesRoot;
    this.appRoot = appRoot;
    this.platformStore = platformStore;
    this.deliveryService = deliveryService;
    this.artifactStore = artifactStore;
    this.integrationsProvider = integrationsProvider;
    this.notifyIntegration = notifyIntegration;
  }

  async startCase({ project, caseId, providerPreference = 'auto', reviewMode = 'deterministic', allowExternalTools = false, replayOf = null } = {}) {
    if (!project) throw new Error('Project is required.');
    const courtCase = await this.caseStore.get(caseId);
    if (!courtCase) throw new Error('Case not found.');
    if (['resolved', 'dismissed'].includes(courtCase.status)) throw new Error('Resolved/dismissed cases cannot start a new runtime execution.');

    const execution = {
      id: `EXE-${randomUUID()}`,
      version: AGENT_RUNTIME_VERSION,
      projectId: project.id,
      projectName: project.name,
      caseId,
      branch: courtCase.branch ?? project.ref ?? null,
      targetBranch: project.targetBranch ?? project.ref ?? null,
      commitSha: courtCase.commitSha ?? null,
      providerPreference,
      reviewMode,
      allowExternalTools,
      replayOf,
      status: 'planned',
      phase: 'planning',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      plan: null,
      graph: null,
      evidence: [],
      routing: null,
      proposal: null,
      review: null,
      court: null,
      approval: null,
      delivery: null,
      artifacts: null,
      checkpoints: [],
      trace: [],
      error: null
    };
    await this.executionStore.save(execution);
    await this.ledger?.append({ type: 'agent_runtime.started', actor: 'agent-runtime', caseId, payload: { executionId: execution.id, projectId: project.id, branch: execution.branch, replayOf } });

    const job = await this.jobManager.createAndStart({
      type: 'agent_runtime',
      label: `Agent Runtime · ${courtCase.title ?? caseId}`,
      projectId: project.id,
      projectName: project.name,
      branch: execution.branch,
      caseId,
      providerPreference,
      metadata: { executionId: execution.id, reviewMode, allowExternalTools, replayOf }
    }, async (ctx) => this.#execute(execution.id, { project, courtCase, providerPreference, reviewMode, allowExternalTools, ctx }));
    await this.executionStore.save({ ...(await this.executionStore.get(execution.id)), jobId: job.id, updatedAt: new Date().toISOString() });

    return { execution: await this.executionStore.get(execution.id), job };
  }

  async getExecution(id) { return this.executionStore.get(id); }

  async listExecutions({ projectId = null, caseId = null, limit = 100 } = {}) {
    const all = await this.executionStore.readAll();
    return all.filter((item) => (!projectId || item.projectId === projectId) && (!caseId || item.caseId === caseId)).slice(-Math.max(1, Math.min(500, Number(limit) || 100))).reverse();
  }

  async approve(id, { actor = 'human-operator', note = '' } = {}) {
    const execution = await this.#requireExecution(id);
    if (execution.status !== 'waiting_human') throw new Error(`Execution is not waiting for human approval: ${execution.status}`);
    const updated = { ...execution, status: 'pr_ready', phase: 'delivery', approval: { decision: 'approve', actor, note: String(note).slice(0, 2_000), at: new Date().toISOString() } };
    await this.executionStore.save(updated);
    if (execution.jobId) await this.jobManager.update(execution.jobId, { status: 'completed', stage: 'delivery', progress: 100, completedAt: new Date().toISOString(), result: { executionId: id, humanApproval: 'approved' }, events: [] });
    await this.ledger?.append({ type: 'agent_runtime.human_approved', actor, caseId: execution.caseId, payload: { executionId: id, note } });
    return updated;
  }

  async reject(id, { actor = 'human-operator', note = '' } = {}) {
    const execution = await this.#requireExecution(id);
    if (!['waiting_human', 'pr_ready'].includes(execution.status)) throw new Error(`Execution cannot be rejected from status: ${execution.status}`);
    const updated = { ...execution, status: 'failed', phase: 'failed', approval: { decision: 'reject', actor, note: String(note).slice(0, 2_000), at: new Date().toISOString() } };
    await this.executionStore.save(updated);
    if (execution.jobId) await this.jobManager.update(execution.jobId, { status: 'failed', stage: 'failed', progress: 100, completedAt: new Date().toISOString(), error: `Human rejected execution: ${String(note).slice(0, 500)}`, result: { executionId: id, humanApproval: 'rejected' }, events: [] });
    await this.ledger?.append({ type: 'agent_runtime.human_rejected', actor, caseId: execution.caseId, payload: { executionId: id, note } });
    return updated;
  }

  async rewind(id) {
    const execution = await this.#requireExecution(id);
    if (!execution.proposal) throw new Error('Execution has no controlled fix proposal.');
    const result = await rewindWorkspace(execution.proposal);
    const updated = { ...execution, status: 'rewound', phase: 'rewind', delivery: null, rewind: result };
    await this.executionStore.save(updated);
    await this.ledger?.append({ type: 'agent_runtime.rewound', actor: 'human-operator', caseId: execution.caseId, payload: { executionId: id, restoredFiles: result.restoredFiles } });
    return updated;
  }

  async deliver(id, { token, title = null, body = null } = {}) {
    const execution = await this.#requireExecution(id);
    if (execution.status !== 'pr_ready') throw new Error('Execution must be human-approved before delivery.');
    if (!execution.proposal) throw new Error('Execution has no proposal.');
    const project = await this.platformStore.getProject(execution.projectId);
    if (!project) throw new Error('Project not found.');

    if (project.kind === 'github') {
      const head = execution.proposal.proposedAgentBranch;
      let deliveryProgress = { provider: 'github', repository: project.repository, branch: head, base: project.targetBranch ?? project.ref, steps: [] };
      try {
        const delivery = await this.deliveryService.createGitHubPullRequest({
          repository: project.repository,
          token,
          base: project.targetBranch ?? project.ref,
          head,
          title: title ?? `[DevCourt] ${execution.proposal.courtCaseId}`,
          body: body ?? buildPullRequestBody(execution),
          diff: execution.proposal.diff,
          onStep: async (step) => {
            deliveryProgress = { ...deliveryProgress, transactionId: step.transactionId, steps: [...deliveryProgress.steps.filter((item) => item.id !== step.id), step] };
            await this.#trace(id, { type: 'delivery_step', agent: 'delivery', ...step });
          }
        });
        const updated = { ...execution, status: 'delivered', phase: 'completed', delivery, completedAt: new Date().toISOString() };
        await this.executionStore.save(updated);
        await this.artifactStore?.persistExecutionState(updated);
        await this.ledger?.append({ type: 'agent_runtime.github_pr_created', actor: 'delivery-agent', caseId: execution.caseId, payload: { executionId: id, repository: project.repository, pullRequest: delivery.pullRequest } });
        return updated;
      } catch (error) {
        const failed = { ...execution, status: 'failed', phase: 'failed', delivery: { ...deliveryProgress, status: 'failed', error: error.message, failedAt: new Date().toISOString() } };
        await this.executionStore.save(failed);
        await this.artifactStore?.persistExecutionState(failed);
        throw error;
      }
    }

    const updated = { ...execution, status: 'delivered', phase: 'completed', delivery: { provider: 'local', mode: 'patch_available', statement: 'Local proje için otomatik merge yapılmadı; retained workspace ve diff artifact kullanılabilir.', steps: [{ id: 'local_patch_available', label: 'Patch artifact hazır', status: 'completed' }] }, completedAt: new Date().toISOString() };
    await this.executionStore.save(updated);
    await this.artifactStore?.persistExecutionState(updated);
    return updated;
  }

  async replay(id, options = {}) {
    const execution = await this.#requireExecution(id);
    const project = await this.platformStore.getProject(execution.projectId);
    if (!project) throw new Error('Project not found.');
    return this.startCase({ project, caseId: execution.caseId, providerPreference: options.providerPreference ?? execution.providerPreference ?? 'auto', reviewMode: options.reviewMode ?? execution.reviewMode ?? 'deterministic', allowExternalTools: options.allowExternalTools ?? execution.allowExternalTools === true, replayOf: execution.id });
  }

  async #execute(executionId, { project, courtCase, providerPreference, reviewMode, allowExternalTools, ctx }) {
    let execution = await this.#requireExecution(executionId);
    let snapshot = null;
    try {
      await this.#phase(executionId, 'intake', ctx, 'Vaka, branch, commit ve policy bağlamı doğrulanıyor.', 5);
      const integrations = await this.integrationsProvider(project);
      const policy = await this.loadPolicy(project);
      const skillPacks = await this.catalogForProject(project);
      const plan = buildRuntimePlan({ courtCase, project, skillPacks, integrations, policy });
      execution = await this.#save(executionId, { plan, graph: plan.graph, status: 'planned', phase: 'planning' });
      await saveCheckpoint(this.executionStore, execution, 'planning', { plan: plan, case: courtCase }, { label: 'Runtime plan' });
      await ctx.stage('planning', `Skill Graph hazırlandı · ${plan.graph.nodes.length} node · ${plan.graph.executionGroups.length} yürütme grubu.`, 12, { executionId, graph: plan.graph });

      await this.#phase(executionId, 'evidence', ctx, 'Uzman kanıt ajanları çalıştırılıyor; yapılandırılmamış kaynaklar güvenli şekilde atlanıyor.', 18);
      const evidence = await buildRuntimeEvidence({ courtCase, project, plan, toolRegistry: this.toolRegistry, allowExternalTools, onEvent: (event) => this.#trace(executionId, event) });
      execution = await this.#save(executionId, { evidence });
      await saveCheckpoint(this.executionStore, execution, 'evidence', { evidence }, { label: 'Evidence snapshot' });
      await ctx.stage('evidence', `${evidence.length} kanıt kaynağı işlendi.`, 28, { evidence: evidence.map((item) => ({ type: item.type, status: item.status, agent: item.agent })) });

      await this.#phase(executionId, 'routing', ctx, 'Repository agent için AI sağlayıcısı, context ve risk profili hazırlanıyor.', 32);
      const settings = await this.providerSettingsStore.read();
      const routePreview = await routeAiProvider(providerPreference, {
        mode: 'fix',
        task: { courtCase, risk: courtCase.risk, domain: courtCase.domain, estimatedInputTokens: Math.max(1_000, (courtCase.affectedFiles?.length ?? 0) * 1_500), sensitive: true },
        settings
      });
      execution = await this.#save(executionId, { routing: sanitizeRouting(routePreview) });
      await ctx.setProvider({ provider: routePreview.provider?.id ?? null, model: routePreview.provider?.model ?? routePreview.provider?.configuredModel ?? null, routingDecision: sanitizeRouting(routePreview) });
      await ctx.stage('routing', routePreview.provider ? `${routePreview.provider.name ?? routePreview.provider.id} seçildi.` : 'Uygun AI sağlayıcısı bulunamadı; execution durduruluyor.', 36, { routing: sanitizeRouting(routePreview) });
      if (!routePreview.provider) throw new Error('Agent Runtime için etkin bir AI sağlayıcısı bulunamadı.');

      await this.#phase(executionId, 'execution', ctx, 'Repository Agent izole workspace içinde çalışıyor.', 40);
      snapshot = await this.materializeProject(project);
      const repositoryConfig = await this.loadPolicy(project, snapshot.rootPath);
      const proposal = await createControlledFixProposal({
        project,
        sourceRoot: snapshot.rootPath,
        courtCase,
        skillPacks,
        policy: repositoryConfig,
        workspacesRoot: this.workspacesRoot,
        providerPreference,
        provider: routePreview.provider,
        providerSettings: settings,
        usageSummary: await this.aiUsageStore.summary({ projectId: project.id }),
        usageStore: this.aiUsageStore,
        jobId: ctx.jobId,
        store: null,
        ledger: this.ledger,
        keepWorkspace: true,
        onProgress: async (stage, message, progress, data) => ctx.stage(stage, message, Math.max(40, Math.min(72, progress)), data),
        onEvent: async (event) => this.#trace(executionId, { ...event, agent: 'repository' })
      });
      let artifactBundle = null;
      if (this.artifactStore) {
        artifactBundle = await this.artifactStore.persistExecution({ execution: { ...execution, phase: 'execution' }, proposal });
      }
      execution = await this.#save(executionId, { proposal, phase: 'execution', artifacts: artifactBundle ? { root: artifactBundle.root, manifestPath: artifactBundle.manifestPath, fileCount: artifactBundle.manifest.files.length } : null });
      await this.artifactStore?.persistExecutionState(execution);
      await saveCheckpoint(this.executionStore, execution, 'execution', { proposal: summarizeProposal(proposal), artifacts: execution.artifacts }, { label: 'Repository agent result' });
      await ctx.stage('execution', `Repository Agent tamamlandı · ${proposal.changes?.count ?? 0} dosya değişikliği.`, 72, { proposalId: proposal.id, status: proposal.status, changedFiles: proposal.changes?.files ?? [] });

      await this.#phase(executionId, 'verification', ctx, 'Verification Agent diff, policy ve test kanıtlarını değerlendiriyor.', 78);
      const verification = buildRuntimeEvidence({ courtCase, project, plan, proposal, mode: 'verification' });
      const verificationEvidence = await verification;
      execution = await this.#save(executionId, { evidence: [...(execution.evidence ?? []), ...verificationEvidence] });
      await ctx.stage('verification', 'Makine doğrulaması tamamlandı.', 82, { evidence: verificationEvidence });

      await this.#phase(executionId, 'review', ctx, 'Independent Reviewer değişikliği bağımsız olarak inceliyor.', 84);
      const review = await buildIndependentReview({ courtCase, proposal, reviewMode, routeAiProvider, providerSettings: settings, aiUsageStore: this.aiUsageStore, projectId: project.id, jobId: ctx.jobId });
      execution = await this.#save(executionId, { review });
      await saveCheckpoint(this.executionStore, execution, 'review', { review }, { label: 'Independent review' });
      await ctx.stage('review', `Bağımsız inceleme: ${review.decision}.`, 88, { review });

      await this.#phase(executionId, 'court', ctx, 'Court Agent deterministik policy ve evidence kapılarını değerlendiriyor.', 90);
      const courtInput = buildCourtInput({ courtCase, proposal, review, evidence: execution.evidence ?? [] });
      const court = judgeCase(repositoryConfig, courtInput);
      execution = await this.#save(executionId, { court });
      await saveCheckpoint(this.executionStore, execution, 'court', { court }, { label: 'Court verdict' });
      await ctx.stage('court', `Court kararı: ${court.status}.`, 94, { court });

      if (court.status === 'rejected') throw new Error(`Court rejected execution: ${court.reasons.map((item) => item.message).join(' · ')}`);
      if (court.humanApprovalRequired) {
        execution = await this.#save(executionId, { status: 'waiting_human', phase: 'human_approval', approval: { required: true, reasons: court.notes, requestedAt: new Date().toISOString() } });
        await ctx.stage('human_approval', 'İnsan onayı bekleniyor. PR veya production delivery henüz yapılmadı.', 96, { approvalRequired: true, reasons: court.notes });
        return { __jobStatus: 'waiting_human', executionId, status: 'waiting_human', court, proposalId: proposal.id };
      }

      execution = await this.#save(executionId, { status: 'pr_ready', phase: 'delivery' });
      await ctx.stage('delivery', 'Court teslimata izin verdi; GitHub PR oluşturmak için teslimat adımı hazır.', 98, { requiresHumanApproval: false });
      return { executionId, status: 'pr_ready', court, proposalId: proposal.id };
    } catch (error) {
      execution = await this.#save(executionId, { status: ctx.signal.aborted ? 'cancelled' : 'failed', phase: ctx.signal.aborted ? 'cancelled' : 'failed', error: error.message });
      await this.ledger?.append({ type: 'agent_runtime.failed', actor: 'agent-runtime', caseId: courtCase.id, payload: { executionId, error: error.message } });
      void this.notifyIntegration?.('agent_runtime.failed', { executionId, caseId: courtCase.id, error: error.message }).catch?.(() => undefined);
      throw error;
    } finally {
      await snapshot?.cleanup?.().catch?.(() => undefined);
    }
  }

  async #phase(id, phase, ctx, message, progress) {
    await this.#save(id, { phase, status: runtimeStatusForPhase(phase) });
    await ctx.stage(phase, message, progress, { phase });
    void this.notifyIntegration?.(`agent_runtime.${phase}`, { executionId: id, phase, message, progress }).catch?.(() => undefined);
  }

  async #trace(id, event) {
    const execution = await this.#requireExecution(id);
    const next = { ...execution, trace: [...(execution.trace ?? []), { id: randomUUID(), at: new Date().toISOString(), ...sanitize(event) }].slice(-500) };
    await this.executionStore.save(next);
  }

  async #save(id, patch) {
    const current = await this.#requireExecution(id);
    return this.executionStore.save({ ...current, ...sanitize(patch), updatedAt: new Date().toISOString() });
  }

  async #requireExecution(id) {
    const execution = await this.executionStore.get(id);
    if (!execution) throw new Error('Agent Runtime execution not found.');
    return execution;
  }
}

function sanitizeRouting(decision) {
  if (!decision) return null;
  return {
    selectedProvider: decision.provider?.id ?? null,
    selectedModel: decision.provider?.model ?? decision.provider?.configuredModel ?? null,
    reasons: decision.reasons ?? [],
    candidates: (decision.candidates ?? []).map((item) => ({ provider: item.provider, score: item.score, ready: item.ready, local: item.local, reason: item.reason })),
    profile: decision.profile ?? null,
    contextPlan: decision.contextPlan ?? null
  };
}

function summarizeProposal(proposal) {
  return {
    id: proposal.id,
    status: proposal.status,
    provider: proposal.provider,
    model: proposal.providerMetadata?.model ?? null,
    workspace: proposal.workspace,
    changes: proposal.changes,
    verification: proposal.verification,
    scope: proposal.scope
  };
}

function buildPullRequestBody(execution) {
  const proposal = execution.proposal;
  return [
    '## DevCourt Agent Runtime',
    '',
    `- Case: ${execution.caseId}`,
    `- Branch: ${execution.branch}`,
    `- Provider: ${proposal?.provider ?? '—'}`,
    `- Model: ${proposal?.providerMetadata?.model ?? '—'}`,
    `- Changed files: ${proposal?.changes?.count ?? 0}`,
    `- Court: ${execution.court?.status ?? '—'}`,
    '',
    '### Evidence',
    ...(execution.evidence ?? []).slice(0, 12).map((item) => `- ${item.type}: ${item.status} · ${item.message ?? ''}`),
    '',
    '### DevCourt safety',
    '- Production değişikliği yapılmadı.',
    '- Automatic merge yapılmadı.',
    '- Diff ve evidence execution kaydında tutuluyor.'
  ].join('\n');
}

export function publicExecution(execution) {
  if (!execution) return null;
  return sanitize({
    ...execution,
    proposal: execution.proposal ? {
      id: execution.proposal.id,
      status: execution.proposal.status,
      provider: execution.proposal.provider,
      providerMetadata: execution.proposal.providerMetadata,
      changes: execution.proposal.changes,
      diff: execution.proposal.diff,
      verification: execution.proposal.verification,
      scope: execution.proposal.scope,
      executionTrace: execution.proposal.executionTrace,
      humanApprovalRequired: execution.proposal.humanApprovalRequired,
      mergeAllowed: execution.proposal.mergeAllowed
    } : null
  });
}

function sanitize(value) {
  try { return JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? String(item) : item)); }
  catch { return { text: String(value) }; }
}
