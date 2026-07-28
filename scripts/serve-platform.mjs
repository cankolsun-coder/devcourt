import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadProjectConfig, normalizeProjectConfig } from '../src/project-config.mjs';
import { JsonRunStore } from '../src/run-store.mjs';
import { JsonCaseStore } from '../src/store.mjs';
import { FileEvidenceLedger } from '../src/evidence-ledger.mjs';
import { runReadOnlyAudit } from '../src/audit-orchestrator.mjs';
import { GitHubRepositoryProvider } from '../src/providers/github-repository-provider.mjs';
import { LocalGitRepositoryProvider } from '../src/providers/local-git-repository-provider.mjs';
import { JsonPlatformStore, validateLocalRepositoryRoot } from '../src/platform-store.mjs';
import { SkillPackRegistry } from '../src/skill-pack-registry.mjs';
import { JsonEntityStore } from '../src/entity-store.mjs';
import { runProjectAdvisory } from '../src/advisory-engine.mjs';
import { createControlledFixProposal } from '../src/fix-orchestrator.mjs';
import { AutomationScheduler, normalizeAutomation, nextOccurrence } from '../src/automation-scheduler.mjs';
import { discoverAiProviders, publicAiProviderStatus, routeAiProvider, buildPublicTaskProfile } from '../src/providers/ai-provider-registry.mjs';
import { ProviderSettingsStore, publicProviderSettings } from '../src/providers/provider-settings-store.mjs';
import { AiUsageStore } from '../src/ai-usage-store.mjs';
import { JobManager } from '../src/job-manager.mjs';
import { AUTOMATION_PROFILES } from '../src/automation-profiles.mjs';
import { N8nWebhookConnector } from '../src/integrations/n8n-webhook-connector.mjs';
import { COMMERCE_CRITICAL_JOURNEYS, COMMERCE_REQUIRED_CAPABILITIES } from '../src/project-presets.mjs';
import { createInstallationAccessToken, getInstallation, listInstallationRepositories, loadGitHubAppConfiguration, githubHeaders } from '../src/github-app-auth.mjs';
import { verifyGitHubWebhookSignature } from '../src/github-webhook.mjs';
import { canTransitionCase, buildCaseTimeline, nextCaseActions } from '../src/case-engine.mjs';
import { rewindWorkspace } from '../src/rewind-engine.mjs';
import { analyzeProductMarket, buildMarketWatchSummary } from '../src/market-intelligence-engine.mjs';
import { Ga4DataConnector } from '../src/integrations/ga4-connector.mjs';
import { AgentRuntime, publicExecution } from '../src/agent-runtime/runtime.mjs';
import { summarizeExecution } from '../src/agent-runtime/runtime-analysis.mjs';
import { createDefaultToolRegistry, createDefaultReadOnlyConnectors } from '../src/agent-runtime/tool-registry.mjs';
import { DeliveryService } from '../src/agent-runtime/delivery-service.mjs';
import { ChangeArtifactStore } from '../src/agent-runtime/change-artifact-store.mjs';
import { createNativeConnectors, publicConnectorStatus, testConnector } from '../src/integrations/connector-registry.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(scriptDir, '..');
const dashboardRoot = path.join(appRoot, 'apps/web');
const vendorFiles = new Map([
  ['/vendor/react.production.min.js', path.join(appRoot, 'node_modules/react/umd/react.production.min.js')],
  ['/vendor/react-dom.production.min.js', path.join(appRoot, 'node_modules/react-dom/umd/react-dom.production.min.js')]
]);
const platformHome = path.resolve(process.env.DEVCOURT_HOME ?? path.join(appRoot, 'platform-data'));
const dataDir = path.join(platformHome, 'data');
const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? '127.0.0.1';
const csrfToken = randomUUID();
const platformStore = new JsonPlatformStore(path.join(platformHome, 'platform.json'));
const runStore = new JsonRunStore(path.join(dataDir, 'runs.json'));
const caseStore = new JsonCaseStore(path.join(dataDir, 'cases.json'));
const ledger = new FileEvidenceLedger(path.join(dataDir, 'evidence-ledger.jsonl'));
const advisoryStore = new JsonEntityStore(path.join(dataDir, 'advisories.json'), 'advisories', { maximumEntries: 200 });
const fixStore = new JsonEntityStore(path.join(dataDir, 'fix-proposals.json'), 'fixProposals', { maximumEntries: 200 });
const automationStore = new JsonEntityStore(path.join(dataDir, 'automations.json'), 'automations', { maximumEntries: 500 });
const automationRunStore = new JsonEntityStore(path.join(dataDir, 'automation-runs.json'), 'automationRuns', { maximumEntries: 2_000 });
const providerSettingsStore = new ProviderSettingsStore(path.join(dataDir, 'provider-settings.json'));
const usageEntityStore = new JsonEntityStore(path.join(dataDir, 'ai-usage.json'), 'aiUsage', { maximumEntries: 5_000 });
const aiUsageStore = new AiUsageStore(usageEntityStore);
const jobStore = new JsonEntityStore(path.join(dataDir, 'jobs.json'), 'jobs', { maximumEntries: 1_000 });
const marketStore = new JsonEntityStore(path.join(dataDir, 'market-intelligence.json'), 'analyses', { maximumEntries: 1_000 });
const agentExecutionStore = new JsonEntityStore(path.join(dataDir, 'agent-executions.json'), 'executions', { maximumEntries: 1_000 });
const jobManager = new JobManager({ store: jobStore });
const skillRegistry = new SkillPackRegistry({ appRoot, platformHome });
const githubSessions = new Map();
const n8nConnector = new N8nWebhookConnector();
const ga4Connector = new Ga4DataConnector();
const readOnlyConnectors = createDefaultReadOnlyConnectors();
const nativeConnectors = createNativeConnectors({ artifactRoot: path.join(platformHome, 'artifacts', 'browser') });
const toolRegistry = createDefaultToolRegistry({ ga4Connector, crmConnector: readOnlyConnectors.crm, marketingConnector: readOnlyConnectors.marketing, nativeConnectors });
const deliveryService = new DeliveryService();
const artifactStore = new ChangeArtifactStore({ root: path.join(platformHome, 'artifacts') });
const agentRuntime = new AgentRuntime({
  executionStore: agentExecutionStore,
  jobManager,
  ledger,
  caseStore,
  skillRegistry,
  providerSettingsStore,
  aiUsageStore,
  toolRegistry,
  materializeProject: materializeProjectForRuntime,
  catalogForProject,
  loadPolicy: loadRuntimePolicy,
  workspacesRoot: path.join(platformHome, 'workspaces'),
  appRoot,
  platformStore,
  deliveryService,
  artifactStore,
  integrationsProvider: async () => ({ ga4: ga4Connector.status(), browser: nativeConnectors.browser_automation.status(), market: true, crm: readOnlyConnectors.crm.status().configured, marketing: readOnlyConnectors.marketing.status().configured, native: publicConnectorStatus(nativeConnectors) }),
  notifyIntegration
});
let activeRun = null;
let activeAdvisory = null;
let activeFix = null;
let agentStatusCache = { at: 0, value: null };
const scheduler = new AutomationScheduler({ store: automationStore, runStore: automationRunStore, onDue: runScheduledAutomation, pollMs: 30_000 });

const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png'
};

await bootstrapPlatform();
await jobManager.initialize();
scheduler.start();
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

const server = createServer(async (request, response) => {
  applySecurityHeaders(response);
  try {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
    if (url.pathname === '/github/setup') return redirectGitHubSetup(response, url);
    if (url.pathname === '/api/github/webhooks' && request.method === 'POST') return await handleWebhook(request, response);
    if (url.pathname.startsWith('/api/')) return await handleApi(request, response, url);
    return await serveStatic(response, url.pathname);
  } catch (error) {
    return json(response, statusForError(error), { error: errorCode(error), message: error instanceof Error ? error.message : String(error) });
  }
});

server.listen(port, host, () => {
  console.log(`DevCourt platform: http://${host}:${port}`);
  console.log(`Platform home: ${platformHome}`);
  console.log('Mode: React control plane + Agent Runtime + evidence-first AI routing + observable automations');
});

function cloudStatus() {
  return {
    mode: process.env.DEVCOURT_CLOUD_MODE ?? 'local_control_plane',
    ready: Boolean(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID),
    components: { api: 'local', durableJobs: 'local-json', realtime: 'sse', objectStorage: 'not_configured', sandbox: 'local-isolated-workspace', database: 'json-store' },
    target: { workers: 'Cloudflare Workers', workflows: 'Cloudflare Workflows', realtime: 'Durable Objects', artifacts: 'R2', queue: 'Queues', database: 'Supabase/Postgres' },
    message: process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID ? 'Cloud credentials detected; deployment resources still require provisioning.' : 'Local-first mode. Cloud adapter is ready for credentialed deployment.'
  };
}

function shutdown() {
  scheduler.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2_000).unref();
}

async function bootstrapPlatform() {
  const config = await loadProjectConfig(appRoot);
  await platformStore.initialize({
    id: 'PRJ-DEVCOURT',
    name: config.displayName,
    kind: 'local',
    rootPath: appRoot,
    vertical: config.vertical,
    mode: config.operatingMode,
    enabledSkills: config.enabledSkills,
    releaseGates: config.releaseGates
  });
}

async function handleApi(request, response, url) {
  const mutating = !['GET', 'HEAD', 'OPTIONS'].includes(request.method ?? 'GET');
  if (mutating) verifyCsrf(request);

  if (request.method === 'GET' && url.pathname === '/api/bootstrap') {
    const app = await loadGitHubAppConfiguration();
    return json(response, 200, {
      csrfToken,
      version: '0.9.1',
      service: 'devcourt',
      mode: 'evidence_first_agent_operations_os',
      githubApp: publicAppStatus(app)
    });
  }

  if (request.method === 'GET' && url.pathname === '/api/health') {
    const activeJobs = await jobManager.list({ status: 'running', limit: 50 });
    return json(response, 200, { ok: true, service: 'devcourt', version: '0.9.1', mode: 'evidence_first_agent_operations_os', active: Boolean(activeRun || activeAdvisory || activeFix || activeJobs.length), operations: { audit: Boolean(activeRun), advisory: Boolean(activeAdvisory), fix: Boolean(activeFix), jobs: activeJobs.length } });
  }

  if (request.method === 'GET' && url.pathname === '/api/state') {
    return json(response, 200, await buildState());
  }

  if (request.method === 'PATCH' && url.pathname === '/api/preferences') {
    const body = await readJsonBody(request, 8_192);
    const patch = {};
    if (['light','dark','system'].includes(body.theme)) patch.theme = body.theme;
    if (body.autoRefreshSeconds !== undefined) patch.autoRefreshSeconds = body.autoRefreshSeconds;
    const preferences = await platformStore.updatePreferences(patch);
    return json(response, 200, { preferences });
  }

  if (request.method === 'GET' && url.pathname === '/api/cloud/status') {
    return json(response, 200, cloudStatus());
  }

  if (request.method === 'GET' && url.pathname === '/api/projects') {
    const state = await platformStore.read();
    return json(response, 200, { projects: state.projects, activeProjectId: state.activeProjectId });
  }

  if (request.method === 'POST' && url.pathname === '/api/projects') {
    const body = await readJsonBody(request, 64_000);
    const project = await createProject(body);
    return json(response, 201, { project });
  }

  const projectSelect = url.pathname.match(/^\/api\/projects\/([^/]+)\/select$/);
  if (request.method === 'POST' && projectSelect) {
    const project = await platformStore.setActiveProject(decodeURIComponent(projectSelect[1]));
    return json(response, 200, { project, state: await buildState() });
  }

  const projectBranches = url.pathname.match(/^\/api\/projects\/([^/]+)\/branches$/);
  if (request.method === 'GET' && projectBranches) {
    const project = await platformStore.getProject(decodeURIComponent(projectBranches[1]));
    if (!project) return json(response, 404, { error: 'PROJECT_NOT_FOUND' });
    return json(response, 200, await listProjectBranches(project));
  }

  const projectBranch = url.pathname.match(/^\/api\/projects\/([^/]+)\/branch$/);
  if (request.method === 'PATCH' && projectBranch) {
    const body = await readJsonBody(request, 16_384);
    const project = await selectProjectBranch(decodeURIComponent(projectBranch[1]), body);
    return json(response, 200, { project, branch: project.ref, state: await buildState() });
  }

  const projectPolicy = url.pathname.match(/^\/api\/projects\/([^/]+)\/policy$/);
  if (request.method === 'PATCH' && projectPolicy) {
    const body = await readJsonBody(request, 64_000);
    const project = await updateProjectPolicy(decodeURIComponent(projectPolicy[1]), body);
    return json(response, 200, { project });
  }

  const projectDelete = url.pathname.match(/^\/api\/projects\/([^/]+)$/);
  if (request.method === 'DELETE' && projectDelete) {
    const projectId = decodeURIComponent(projectDelete[1]);
    if (projectId === 'PRJ-DEVCOURT') throw clientError('The bootstrap DevCourt project cannot be removed');
    return json(response, 200, await platformStore.removeProject(projectId));
  }

  if (request.method === 'GET' && url.pathname === '/api/runs') {
    const projectId = url.searchParams.get('projectId');
    const runs = await runStore.readAll();
    return json(response, 200, { runs: runs.filter((run) => !projectId || run.projectId === projectId).slice(-100).reverse() });
  }

  const runDetail = url.pathname.match(/^\/api\/runs\/([^/]+)$/);
  if (request.method === 'GET' && runDetail) {
    const run = (await runStore.readAll()).find((item) => item.id === decodeURIComponent(runDetail[1]));
    if (!run) return json(response, 404, { error: 'RUN_NOT_FOUND' });
    return json(response, 200, { run });
  }

  if (request.method === 'POST' && url.pathname === '/api/audits/run') {
    const body = await readJsonBody(request, 32_768);
    const project = body.projectId ? await platformStore.getProject(body.projectId) : await platformStore.getActiveProject();
    if (!project) throw clientError('No project is connected');
    if (body.async === true) {
      const job = await jobManager.createAndStart({
        type: 'audit', label: `${project.name} repository denetimi`, projectId: project.id, projectName: project.name,
        branch: project.ref, metadata: { scope: body.scope ?? null }
      }, async (job) => executeAuditJob({ project, scope: body.scope ?? null, job }));
      return json(response, 202, { job });
    }
    if (activeRun) return json(response, 409, { error: 'AUDIT_ALREADY_RUNNING', message: 'Başka bir denetim halen çalışıyor.' });
    activeRun = runProjectAudit(project, body.scope ?? null);
    try {
      const run = await activeRun;
      await syncCases(run);
      void notifyIntegration('audit.completed', summarizeRunEvent(run));
      return json(response, 201, { run });
    } finally {
      activeRun = null;
    }
  }

  if (request.method === 'GET' && url.pathname === '/api/cases') {
    const projectId = url.searchParams.get('projectId');
    const branch = url.searchParams.get('branch');
    const cases = await caseStore.readAll();
    return json(response, 200, { cases: cases.filter((item) => (!projectId || item.projectId === projectId) && (!branch || branch === 'all' || item.branch === branch)).sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority)) });
  }

  const caseDetail = url.pathname.match(/^\/api\/cases\/([^/]+)$/);
  if (request.method === 'GET' && caseDetail) {
    const id = decodeURIComponent(caseDetail[1]);
    const courtCase = (await caseStore.readAll()).find((item) => item.id === id);
    if (!courtCase) return json(response, 404, { error: 'CASE_NOT_FOUND' });
    const timeline = buildCaseTimeline(courtCase, await ledger.readAll(), await jobManager.list({ projectId: courtCase.projectId, limit: 500 }), await fixStore.readAll());
    const usage = await aiUsageStore.list({ projectId: courtCase.projectId, limit: 500 });
    return json(response, 200, { case: { ...courtCase, nextActions: nextCaseActions(courtCase) }, timeline, usage: usage.filter((item) => item.caseId === id) });
  }

  const caseUpdate = url.pathname.match(/^\/api\/cases\/([^/]+)$/);
  if (request.method === 'PATCH' && caseUpdate) {
    const body = await readJsonBody(request, 16_384);
    const id = decodeURIComponent(caseUpdate[1]);
    const existing = (await caseStore.readAll()).find((item) => item.id === id);
    if (!existing) return json(response, 404, { error: 'CASE_NOT_FOUND' });
    const requestedStatus = ['proposed', 'accepted', 'in_progress', 'evidence_required', 'resolved', 'dismissed'].includes(body.status) ? body.status : existing.status;
    if (!canTransitionCase(existing.status, requestedStatus)) throw clientError(`Geçersiz vaka geçişi: ${existing.status} → ${requestedStatus}`);
    const status = requestedStatus;
    const updated = await caseStore.upsert({ ...existing, status, notes: typeof body.notes === 'string' ? body.notes.slice(0, 2_000) : existing.notes });
    await ledger.append({ type: 'case.status_changed', actor: 'human-operator', caseId: id, payload: { from: existing.status, to: status } });
    return json(response, 200, { case: updated });
  }

  if (request.method === 'GET' && url.pathname === '/api/integrations/native') {
    return json(response, 200, { connectors: publicConnectorStatus(nativeConnectors) });
  }

  const nativeConnectorTest = url.pathname.match(/^\/api\/integrations\/native\/([^/]+)\/test$/);
  if (request.method === 'POST' && nativeConnectorTest) {
    const id = decodeURIComponent(nativeConnectorTest[1]);
    const body = await readJsonBody(request, 32_768);
    const result = await testConnector(nativeConnectors, id, body);
    await ledger.append({ type: 'integration.tested', actor: 'human-operator', caseId: null, payload: { connector: id, ok: true } });
    return json(response, 200, { result });
  }

  const nativeConnectorQuery = url.pathname.match(/^\/api\/integrations\/native\/([^/]+)\/query$/);
  if (request.method === 'POST' && nativeConnectorQuery) {
    const id = decodeURIComponent(nativeConnectorQuery[1]);
    const body = await readJsonBody(request, 200_000);
    const connector = nativeConnectors[id];
    if (!connector) return json(response, 404, { error: 'INTEGRATION_NOT_FOUND' });
    if (body.operation === 'shopify.products') return json(response, 200, { result: await connector.getProducts(body.args ?? {}) });
    if (body.operation === 'shopify.orders') return json(response, 200, { result: await connector.getOrders(body.args ?? {}) });
    if (body.operation === 'shopify.inventory') return json(response, 200, { result: await connector.getInventory(body.args ?? {}) });
    if (body.operation === 'brevo.campaigns') return json(response, 200, { result: await connector.getCampaigns(body.args ?? {}) });
    if (body.operation === 'brevo.contacts') return json(response, 200, { result: await connector.getContacts(body.args ?? {}) });
    if (body.operation === 'search_console.query') return json(response, 200, { result: await connector.querySearchAnalytics(body.args ?? {}) });
    if (body.operation === 'google_ads.campaigns') return json(response, 200, { result: await connector.campaignPerformance(body.args ?? {}) });
    if (body.operation === 'meta_ads.insights') return json(response, 200, { result: await connector.insights(body.args ?? {}) });
    if (body.operation === 'iyzico.payment') return json(response, 200, { result: await connector.retrievePayment(body.args ?? {}) });
    if (body.operation === 'iyzico.report') return json(response, 200, { result: await connector.reportingDetails(body.args ?? {}) });
    if (body.operation === 'supabase.table') return json(response, 200, { result: await connector.readTable(body.args?.table, body.args ?? {}) });
    if (body.operation === 'browser.run') return json(response, 200, { result: await connector.run(body.args ?? {}) });
    throw clientError(`Unsupported connector operation: ${body.operation}`);
  }

  if (request.method === 'GET' && url.pathname === '/api/agent-runtime/agents') {
    const { publicAgentCatalog } = await import('../src/agent-runtime/agent-catalog.mjs');
    return json(response, 200, { agents: publicAgentCatalog(), tools: toolRegistry.list() });
  }

  if (request.method === 'GET' && url.pathname === '/api/agent-runtime/executions') {
    const projectId = url.searchParams.get('projectId');
    const caseId = url.searchParams.get('caseId');
    return json(response, 200, { executions: (await agentRuntime.listExecutions({ projectId, caseId, limit: 100 })).map(summarizeExecution) });
  }

  const runtimeExecutionDetail = url.pathname.match(/^\/api\/agent-runtime\/executions\/([^/]+)$/);
  if (request.method === 'GET' && runtimeExecutionDetail) {
    const execution = await agentRuntime.getExecution(decodeURIComponent(runtimeExecutionDetail[1]));
    if (!execution) return json(response, 404, { error: 'AGENT_EXECUTION_NOT_FOUND' });
    return json(response, 200, { execution: publicExecution(execution) });
  }

  if (request.method === 'POST' && url.pathname === '/api/agent-runtime/start') {
    const body = await readJsonBody(request, 64_000);
    const project = body.projectId ? await platformStore.getProject(body.projectId) : await platformStore.getActiveProject();
    if (!project) throw clientError('Project not found');
    const result = await agentRuntime.startCase({
      project,
      caseId: required(body.caseId, 'caseId'),
      providerPreference: typeof body.providerPreference === 'string' ? body.providerPreference : 'auto',
      reviewMode: ['deterministic', 'ai'].includes(body.reviewMode) ? body.reviewMode : 'deterministic',
      allowExternalTools: body.allowExternalTools === true
    });
    return json(response, 202, { execution: publicExecution(result.execution), job: result.job });
  }

  const runtimeApprove = url.pathname.match(/^\/api\/agent-runtime\/executions\/([^/]+)\/approve$/);
  if (request.method === 'POST' && runtimeApprove) {
    const body = await readJsonBody(request, 16_384);
    return json(response, 200, { execution: publicExecution(await agentRuntime.approve(decodeURIComponent(runtimeApprove[1]), { actor: 'human-operator', note: body.note ?? '' })) });
  }

  const runtimeReject = url.pathname.match(/^\/api\/agent-runtime\/executions\/([^/]+)\/reject$/);
  if (request.method === 'POST' && runtimeReject) {
    const body = await readJsonBody(request, 16_384);
    return json(response, 200, { execution: publicExecution(await agentRuntime.reject(decodeURIComponent(runtimeReject[1]), { actor: 'human-operator', note: body.note ?? '' })) });
  }

  const runtimeRewind = url.pathname.match(/^\/api\/agent-runtime\/executions\/([^/]+)\/rewind$/);
  if (request.method === 'POST' && runtimeRewind) {
    return json(response, 200, { execution: publicExecution(await agentRuntime.rewind(decodeURIComponent(runtimeRewind[1]))) });
  }

  const runtimeReplay = url.pathname.match(/^\/api\/agent-runtime\/executions\/([^/]+)\/replay$/);
  if (request.method === 'POST' && runtimeReplay) {
    const body = await readJsonBody(request, 16_384);
    const result = await agentRuntime.replay(decodeURIComponent(runtimeReplay[1]), body);
    return json(response, 202, { execution: publicExecution(result.execution), job: result.job });
  }

  const runtimeDeliver = url.pathname.match(/^\/api\/agent-runtime\/executions\/([^/]+)\/deliver$/);
  if (request.method === 'POST' && runtimeDeliver) {
    const body = await readJsonBody(request, 32_768);
    const execution = await agentRuntime.getExecution(decodeURIComponent(runtimeDeliver[1]));
    if (!execution) return json(response, 404, { error: 'AGENT_EXECUTION_NOT_FOUND' });
    const project = await platformStore.getProject(execution.projectId);
    if (!project) throw clientError('Project not found');
    const token = project.kind === 'github' ? await resolveGitHubToken(project) : null;
    return json(response, 200, { execution: publicExecution(await agentRuntime.deliver(decodeURIComponent(runtimeDeliver[1]), { token, title: body.title, body: body.body })) });
  }

  const runtimeArtifactManifest = url.pathname.match(/^\/api\/agent-runtime\/executions\/([^/]+)\/artifacts\/manifest$/);
  if (request.method === 'GET' && runtimeArtifactManifest) {
    const executionId = decodeURIComponent(runtimeArtifactManifest[1]);
    return json(response, 200, { manifest: await artifactStore.getManifest(executionId) });
  }

  const runtimeArtifactFile = url.pathname.match(/^\/api\/agent-runtime\/executions\/([^/]+)\/artifacts\/file$/);
  if (request.method === 'GET' && runtimeArtifactFile) {
    const executionId = decodeURIComponent(runtimeArtifactFile[1]);
    const relativePath = url.searchParams.get('path');
    const side = url.searchParams.get('side') || 'after';
    if (!relativePath) throw clientError('path query parameter is required');
    return json(response, 200, { artifact: await artifactStore.readFileArtifact(executionId, relativePath, side) });
  }

  if (request.method === 'GET' && url.pathname === '/api/market/products') {
    const projectId = url.searchParams.get('projectId') ?? (await platformStore.getActiveProject())?.id ?? null;
    const analyses = (await marketStore.readAll()).filter((item) => !projectId || item.projectId === projectId).slice().reverse();
    return json(response, 200, { analyses, summary: buildMarketWatchSummary(analyses) });
  }

  if (request.method === 'POST' && url.pathname === '/api/market/analyze') {
    const body = await readJsonBody(request, 500_000);
    const project = body.projectId ? await platformStore.getProject(body.projectId) : await platformStore.getActiveProject();
    if (!project) throw clientError('Project not found');
    const analysis = analyzeProductMarket(body);
    const saved = await marketStore.save({ ...analysis, projectId: project.id, projectName: project.name });
    await ledger.append({ type: 'market.analysis_created', actor: 'market-intelligence', caseId: saved.product.id, payload: { projectId: project.id, productId: saved.product.id, anomalyCount: saved.anomalies.length } });
    return json(response, 201, { analysis: saved });
  }

  if (request.method === 'GET' && url.pathname === '/api/ledger/verify') {
    return json(response, 200, await ledger.verify());
  }

  if (request.method === 'GET' && url.pathname === '/api/ledger/entries') {
    const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit') ?? 100)));
    const entries = await ledger.readAll();
    return json(response, 200, { entries: entries.slice(-limit).reverse(), verification: await ledger.verify() });
  }

  if (request.method === 'GET' && ['/api/skills', '/api/skills/catalog'].includes(url.pathname)) {
    const activeProject = await platformStore.getActiveProject();
    const latestRun = activeProject ? await runStore.latest(activeProject.id, activeProject.ref ?? null) : null;
    const packs = await catalogForProject(activeProject);
    const assessments = new Map((latestRun?.skillAssessments ?? []).map((item) => [item.id, item]));
    return json(response, 200, { skills: packs.map((pack) => ({ ...pack, instructions: undefined, manifest: undefined, path: undefined, ...(assessments.get(pack.id) ?? {}) })) });
  }

  const skillDetail = url.pathname.match(/^\/api\/skills\/([^/]+)$/);
  if (request.method === 'GET' && skillDetail) {
    const activeProject = await platformStore.getActiveProject();
    const pack = await skillRegistry.get(decodeURIComponent(skillDetail[1]), { projectRoot: activeProject?.kind === 'local' ? activeProject.rootPath : null, enabledSkillIds: activeProject?.enabledSkills });
    if (!pack) return json(response, 404, { error: 'SKILL_NOT_FOUND' });
    return json(response, 200, { skill: pack });
  }

  if (request.method === 'POST' && url.pathname === '/api/skills/install') {
    const body = await readJsonBody(request, 32_768);
    const skill = await skillRegistry.installFromDirectory(required(body.sourcePath, 'sourcePath'));
    await ledger.append({ type: 'skill.installed', actor: 'human-operator', caseId: null, payload: { skillId: skill.id, version: skill.version, source: body.sourcePath } });
    return json(response, 201, { skill });
  }

  const skillToggle = url.pathname.match(/^\/api\/skills\/([^/]+)\/enable$/);
  if (request.method === 'PATCH' && skillToggle) {
    const body = await readJsonBody(request, 8_192);
    const activeProject = await platformStore.getActiveProject();
    if (!activeProject) throw clientError('No active project');
    const skillId = decodeURIComponent(skillToggle[1]);
    const catalog = await catalogForProject(activeProject);
    if (!catalog.some((item) => item.id === skillId)) throw clientError('Skill pack not found');
    const enabled = new Set(activeProject.enabledSkills);
    if (body.enabled === false) enabled.delete(skillId); else enabled.add(skillId);
    const project = await platformStore.updateProject(activeProject.id, { enabledSkills: [...enabled] });
    await ledger.append({ type: 'skill.toggled', actor: 'human-operator', caseId: null, payload: { projectId: project.id, skillId, enabled: body.enabled !== false } });
    return json(response, 200, { project });
  }

  const skillExport = url.pathname.match(/^\/api\/skills\/([^/]+)\/export-claude$/);
  if (request.method === 'POST' && skillExport) {
    const activeProject = await platformStore.getActiveProject();
    if (!activeProject || activeProject.kind !== 'local') throw clientError('Claude-compatible export currently requires a local project');
    const result = await skillRegistry.exportClaudeCompatible(decodeURIComponent(skillExport[1]), activeProject.rootPath, { projectRoot: activeProject.rootPath, enabledSkillIds: activeProject.enabledSkills });
    await ledger.append({ type: 'skill.exported_to_claude', actor: 'human-operator', caseId: null, payload: { projectId: activeProject.id, skillId: result.skillId, destination: result.destination } });
    return json(response, 200, result);
  }

  if (request.method === 'GET' && url.pathname === '/api/opportunities') {
    const projectId = url.searchParams.get('projectId') ?? (await platformStore.getActiveProject())?.id;
    const opportunityProject = projectId ? await platformStore.getProject(projectId) : null;
    const shouldScopeToRef = opportunityProject?.kind === 'github'
      || opportunityProject?.snapshotMode === 'committed_ref';
    const sourceRef = shouldScopeToRef ? (opportunityProject?.ref ?? null) : null;
    const run = projectId ? await runStore.latest(projectId, sourceRef) : null;
    return json(response, 200, { opportunities: run?.opportunities ?? [], summary: run?.opportunitySummary ?? null, sourceRunId: run?.id ?? null });
  }

  if (request.method === 'GET' && url.pathname === '/api/advisories') {
    const projectId = url.searchParams.get('projectId');
    const advisories = await advisoryStore.readAll();
    return json(response, 200, { advisories: advisories.filter((item) => !projectId || item.projectId === projectId).slice().reverse() });
  }

  if (request.method === 'POST' && url.pathname === '/api/advisories/run') {
    const body = await readJsonBody(request, 32_768);
    const project = body.projectId ? await platformStore.getProject(body.projectId) : await platformStore.getActiveProject();
    if (!project) throw clientError('No project is connected');
    const run = await runStore.latest(project.id, project.ref ?? null);
    if (!run) throw clientError('Run a repository audit for the selected branch before AI advisory');
    if (body.async === true) {
      await ensureAiJobCapacity();
      const job = await jobManager.createAndStart({
        type: 'advisory', label: `${project.name} AI danışmanlık`, projectId: project.id, projectName: project.name,
        branch: project.ref, providerPreference: body.provider ?? 'auto', metadata: { sourceRunId: run.id }
      }, async (job) => executeAdvisoryJob({ project, run, providerPreference: body.provider ?? 'auto', job }));
      return json(response, 202, { job });
    }
    if (activeAdvisory) return json(response, 409, { error: 'ADVISORY_ALREADY_RUNNING', message: 'Başka bir AI danışmanlık çalışması devam ediyor.' });
    activeAdvisory = executeAdvisory({ project, run, providerPreference: body.provider ?? 'auto' });
    try {
      const advisory = await activeAdvisory;
      void notifyIntegration('advisory.completed', summarizeAdvisoryEvent(advisory));
      return json(response, 201, { advisory });
    } finally { activeAdvisory = null; }
  }

  if (request.method === 'GET' && ['/api/agents/status', '/api/ai/providers'].includes(url.pathname)) {
    return json(response, 200, await getAgentStatus({ force: url.searchParams.get('force') === '1' }));
  }

  if (request.method === 'GET' && url.pathname === '/api/ai/settings') {
    return json(response, 200, { settings: publicProviderSettings(await providerSettingsStore.read()), status: await getAgentStatus({ force: url.searchParams.get('force') === '1' }) });
  }

  if (request.method === 'PATCH' && url.pathname === '/api/ai/routing') {
    const body = await readJsonBody(request, 32_768);
    const routing = await providerSettingsStore.updateRouting(body);
    agentStatusCache = { at: 0, value: null };
    await ledger.append({ type: 'ai.routing_updated', actor: 'human-operator', caseId: null, payload: routing });
    return json(response, 200, { routing, settings: publicProviderSettings(await providerSettingsStore.read()) });
  }

  const providerSetting = url.pathname.match(/^\/api\/ai\/providers\/([^/]+)$/);
  if (request.method === 'PATCH' && providerSetting) {
    const body = await readJsonBody(request, 32_768);
    const provider = await providerSettingsStore.updateProvider(decodeURIComponent(providerSetting[1]), body);
    agentStatusCache = { at: 0, value: null };
    await ledger.append({ type: 'ai.provider_updated', actor: 'human-operator', caseId: null, payload: { providerId: decodeURIComponent(providerSetting[1]), enabled: provider.enabled, allowModes: provider.allowModes, maxRisk: provider.maxRisk } });
    return json(response, 200, { provider, status: await getAgentStatus({ force: true }) });
  }

  const providerTest = url.pathname.match(/^\/api\/ai\/providers\/([^/]+)\/test$/);
  if (request.method === 'POST' && providerTest) {
    const body = await readJsonBody(request, 16_384);
    const providerId = decodeURIComponent(providerTest[1]);
    const settings = await providerSettingsStore.read();
    const discovered = await discoverAiProviders({ settings });
    const entry = discovered.find((item) => item.provider.id === providerId);
    if (!entry) return json(response, 404, { error: 'PROVIDER_NOT_FOUND' });
    if (typeof entry.provider.testModel !== 'function') return json(response, 409, { error: 'PROVIDER_TEST_UNSUPPORTED' });
    const result = await entry.provider.testModel(typeof body.model === 'string' ? body.model : undefined);
    return json(response, result.ok ? 200 : 503, { ...result, statusCheckOnly: false, usageMayBeConsumed: !entry.status.local });
  }

  if (request.method === 'POST' && url.pathname === '/api/ai/providers/custom') {
    const body = await readJsonBody(request, 32_768);
    const provider = await providerSettingsStore.addCustomProvider(body);
    agentStatusCache = { at: 0, value: null };
    return json(response, 201, { provider, settings: publicProviderSettings(await providerSettingsStore.read()) });
  }

  const customProviderDelete = url.pathname.match(/^\/api\/ai\/providers\/(custom-[^/]+)$/);
  if (request.method === 'DELETE' && customProviderDelete) {
    const removed = await providerSettingsStore.removeCustomProvider(decodeURIComponent(customProviderDelete[1]));
    agentStatusCache = { at: 0, value: null };
    return json(response, 200, { removed });
  }

  if (request.method === 'GET' && url.pathname === '/api/ai/usage') {
    const projectId = url.searchParams.get('projectId') ?? (await platformStore.getActiveProject())?.id ?? null;
    return json(response, 200, { summary: await aiUsageStore.summary({ projectId }), entries: await aiUsageStore.list({ projectId, limit: Number(url.searchParams.get('limit') ?? 100) }) });
  }

  if (request.method === 'GET' && url.pathname === '/api/ai/router/preview') {
    const caseId = url.searchParams.get('caseId');
    const mode = url.searchParams.get('mode') === 'advisory' ? 'advisory' : 'fix';
    const courtCase = caseId ? (await caseStore.readAll()).find((item) => item.id === caseId) : null;
    const settings = await providerSettingsStore.read();
    const entries = await discoverAiProviders({ settings });
    const decision = await routeAiProvider(url.searchParams.get('provider') || 'auto', { mode, task: { courtCase, domain: courtCase?.domain, risk: courtCase?.risk, sensitive: courtCase?.protectedDomain === true }, settings, usageSummary: await aiUsageStore.summary({ projectId: courtCase?.projectId ?? null }), entries });
    return json(response, 200, { profile: buildPublicTaskProfile({ mode, courtCase }), decision: publicRoutingDecision(decision) });
  }

  if (request.method === 'GET' && url.pathname === '/api/jobs') {
    return json(response, 200, { jobs: await jobManager.list({ projectId: url.searchParams.get('projectId'), type: url.searchParams.get('type'), status: url.searchParams.get('status'), limit: Number(url.searchParams.get('limit') ?? 100) }) });
  }

  const jobItem = url.pathname.match(/^\/api\/jobs\/([^/]+)$/);
  if (request.method === 'GET' && jobItem) {
    const job = await jobManager.get(decodeURIComponent(jobItem[1]));
    if (!job) return json(response, 404, { error: 'JOB_NOT_FOUND' });
    return json(response, 200, { job });
  }

  const jobEvents = url.pathname.match(/^\/api\/jobs\/([^/]+)\/events$/);
  if (request.method === 'GET' && jobEvents) return streamJobEvents(request, response, decodeURIComponent(jobEvents[1]));

  const jobCancel = url.pathname.match(/^\/api\/jobs\/([^/]+)\/cancel$/);
  if (request.method === 'POST' && jobCancel) return json(response, 202, { job: await jobManager.cancel(decodeURIComponent(jobCancel[1])) });

  const jobRetry = url.pathname.match(/^\/api\/jobs\/([^/]+)\/retry$/);
  if (request.method === 'POST' && jobRetry) {
    const original = await jobManager.get(decodeURIComponent(jobRetry[1]));
    if (!original) return json(response, 404, { error: 'JOB_NOT_FOUND' });
    if (!['failed','cancelled','interrupted'].includes(original.status)) throw clientError('Only failed, cancelled or interrupted jobs can be retried');
    return json(response, 202, { job: await retryJob(original) });
  }

  if (request.method === 'GET' && url.pathname === '/api/ollama/models') {
    const discovered = await discoverAiProviders();
    const entry = discovered.find((item) => item.provider.id === 'ollama_local');
    return json(response, entry?.status.available ? 200 : 503, { provider: publicAiProviderStatus(entry), models: entry?.status.models ?? [] });
  }

  if (request.method === 'POST' && url.pathname === '/api/ollama/test') {
    const body = await readJsonBody(request, 8_192);
    const discovered = await discoverAiProviders();
    const entry = discovered.find((item) => item.provider.id === 'ollama_local');
    if (!entry?.status.available) return json(response, 503, { error: 'OLLAMA_NOT_READY', message: entry?.status.message ?? 'Ollama is not available' });
    return json(response, 200, await entry.provider.testModel(typeof body.model === 'string' ? body.model : undefined));
  }

  if (request.method === 'POST' && url.pathname === '/api/automations/preview') {
    const body = await readJsonBody(request, 32_768);
    const project = await platformStore.getProject(body.projectId);
    if (!project) throw clientError('Project not found');
    const normalized = normalizeAutomation({ ...body, id: body.id || `PREVIEW-${randomUUID()}`, ref: body.ref || project.ref || null, targetBranch: body.targetBranch || project.targetBranch || project.ref || null });
    const next = nextOccurrence(normalized, new Date());
    return json(response, 200, { automation: normalized, nextRunAt: next?.toISOString() ?? null, summary: automationPreviewSummary(normalized, next) });
  }

  if (request.method === 'GET' && url.pathname === '/api/automation-profiles') {
    return json(response, 200, { profiles: AUTOMATION_PROFILES });
  }

  if (request.method === 'GET' && url.pathname === '/api/automation-runs') {
    return json(response, 200, { runs: await scheduler.listRuns(url.searchParams.get('automationId'), url.searchParams.get('projectId')) });
  }

  if (request.method === 'GET' && url.pathname === '/api/automations') {
    const projectId = url.searchParams.get('projectId');
    return json(response, 200, { automations: await scheduler.list(projectId) });
  }

  if (request.method === 'POST' && url.pathname === '/api/automations') {
    const body = await readJsonBody(request, 32_768);
    const project = await platformStore.getProject(body.projectId);
    if (!project) throw clientError('Project not found');
    const automation = await scheduler.create({ ...body, ref: body.ref || project.ref || null, targetBranch: body.targetBranch || project.targetBranch || project.ref || null });
    await ledger.append({ type: 'automation.created', actor: 'human-operator', caseId: automation.id, payload: { projectId: automation.projectId, cadence: automation.cadence, nextRunAt: automation.nextRunAt } });
    return json(response, 201, { automation });
  }

  const automationItem = url.pathname.match(/^\/api\/automations\/([^/]+)$/);
  if (request.method === 'PATCH' && automationItem) {
    const body = await readJsonBody(request, 32_768);
    const automation = await scheduler.update(decodeURIComponent(automationItem[1]), body);
    return json(response, 200, { automation });
  }
  if (request.method === 'DELETE' && automationItem) {
    return json(response, 200, { removed: await scheduler.remove(decodeURIComponent(automationItem[1])) });
  }
  const automationRun = url.pathname.match(/^\/api\/automations\/([^/]+)\/run$/);
  if (request.method === 'POST' && automationRun) {
    const automation = await automationStore.get(decodeURIComponent(automationRun[1]));
    if (!automation) return json(response, 404, { error: 'AUTOMATION_NOT_FOUND' });
    return json(response, 201, { run: await scheduler.execute(automation, { trigger: 'manual' }) });
  }

  const fixGlassBox = url.pathname.match(/^\/api\/fixes\/([^/]+)\/glass-box$/);
  if (request.method === 'GET' && fixGlassBox) {
    const proposal = await fixStore.get(decodeURIComponent(fixGlassBox[1]));
    if (!proposal) return json(response, 404, { error: 'FIX_NOT_FOUND' });
    const usage = await aiUsageStore.list({ projectId: proposal.projectId, limit: 500 });
    return json(response, 200, { fixProposal: proposal, usage: usage.filter((item) => item.caseId === proposal.courtCaseId || item.jobId === proposal.jobId) });
  }

  if (request.method === 'GET' && url.pathname === '/api/fixes') {
    const projectId = url.searchParams.get('projectId');
    const proposals = await fixStore.readAll();
    return json(response, 200, { fixProposals: proposals.filter((item) => !projectId || item.projectId === projectId).slice().reverse() });
  }

  const fixDetail = url.pathname.match(/^\/api\/fixes\/([^/]+)$/);
  if (request.method === 'GET' && fixDetail) {
    const proposal = await fixStore.get(decodeURIComponent(fixDetail[1]));
    if (!proposal) return json(response, 404, { error: 'FIX_NOT_FOUND' });
    return json(response, 200, { fixProposal: proposal });
  }

  const fixRewind = url.pathname.match(/^\/api\/fixes\/([^/]+)\/rewind$/);
  if (request.method === 'POST' && fixRewind) {
    const id = decodeURIComponent(fixRewind[1]);
    const proposal = await fixStore.get(id);
    if (!proposal) return json(response, 404, { error: 'FIX_NOT_FOUND' });
    const result = await rewindWorkspace(proposal);
    const updated = await fixStore.save({ ...proposal, status: 'rewound', rewind: result });
    await ledger.append({ type: 'fix.rewound', actor: 'human-operator', caseId: proposal.courtCaseId, payload: { fixId: id, restoredFiles: result.restoredFiles } });
    return json(response, 200, { fixProposal: updated, rewind: result });
  }

  const fixReplay = url.pathname.match(/^\/api\/fixes\/([^/]+)\/replay$/);
  if (request.method === 'POST' && fixReplay) {
    const proposal = await fixStore.get(decodeURIComponent(fixReplay[1]));
    if (!proposal) return json(response, 404, { error: 'FIX_NOT_FOUND' });
    const courtCase = (await caseStore.readAll()).find((item) => item.id === proposal.courtCaseId);
    const project = courtCase ? await platformStore.getProject(courtCase.projectId) : null;
    if (!courtCase || !project) throw clientError('Replay için vaka veya proje bulunamadı');
    if (courtCase.branch && project.ref !== courtCase.branch) throw clientError(`Replay için ${courtCase.branch} branch'i seçilmeli`);
    await ensureAiJobCapacity();
    const job = await jobManager.createAndStart({ type:'fix', label:`${courtCase.priority} · ${courtCase.title} · replay`, projectId:project.id, projectName:project.name, branch:courtCase.branch ?? project.ref, caseId:courtCase.id, providerPreference:proposal.provider ?? 'auto', metadata:{ replayOf:proposal.id, rewindBeforeReplay:true } }, async (job) => executeFixJob({ project, courtCase, providerPreference:proposal.provider ?? 'auto', keepWorkspace:true, job }));
    return json(response, 202, { job });
  }

  if (request.method === 'POST' && url.pathname === '/api/fixes/propose') {
    const body = await readJsonBody(request, 32_768);
    const courtCase = (await caseStore.readAll()).find((item) => item.id === body.caseId);
    if (!courtCase) throw clientError('Case not found');
    const project = await platformStore.getProject(courtCase.projectId);
    if (!project) throw clientError('Project not found');
    if (courtCase.branch && project.ref !== courtCase.branch) throw clientError(`Bu vaka ${courtCase.branch} branch'ine ait. Önce proje branch'ini bu değere değiştirin.`);
    if (body.async === true) {
      await ensureAiJobCapacity();
      const job = await jobManager.createAndStart({
        type: 'fix', label: `${courtCase.priority} · ${courtCase.title}`, projectId: project.id, projectName: project.name,
        branch: courtCase.branch ?? project.ref, caseId: courtCase.id, providerPreference: body.provider ?? 'auto',
        metadata: { risk: courtCase.risk, domain: courtCase.domain, sourceRunId: courtCase.sourceRunId }
      }, async (job) => executeFixJob({ project, courtCase, providerPreference: body.provider ?? 'auto', keepWorkspace: body.keepWorkspace !== false, job }));
      return json(response, 202, { job });
    }
    if (activeFix) return json(response, 409, { error: 'FIX_ALREADY_RUNNING', message: 'Başka bir kontrollü düzeltme çalışıyor.' });
    activeFix = executeFix({ project, courtCase, providerPreference: body.provider ?? 'auto', keepWorkspace: body.keepWorkspace !== false });
    try {
      const fixProposal = await activeFix;
      void notifyIntegration('fix.completed', summarizeFixEvent(fixProposal));
      return json(response, 201, { fixProposal });
    } finally { activeFix = null; }
  }

  if (request.method === 'POST' && url.pathname === '/api/integrations/n8n/test') {
    const body = await readJsonBody(request, 16_384);
    return json(response, 200, await n8nConnector.send('integration.test', { message: body.message || 'DevCourt n8n bağlantı testi', projectId: (await platformStore.getActiveProject())?.id ?? null }));
  }

  if (request.method === 'GET' && url.pathname === '/api/integrations') {
    return json(response, 200, await integrationStatus());
  }

  if (request.method === 'GET' && url.pathname === '/api/integrations/ga4/status') {
    return json(response, 200, ga4Connector.status());
  }

  if (request.method === 'POST' && url.pathname === '/api/integrations/ga4/report') {
    const body = await readJsonBody(request, 32_768);
    return json(response, 200, await ga4Connector.runReport(body));
  }

  if (request.method === 'POST' && url.pathname === '/api/integrations/github/session') {
    const body = await readJsonBody(request, 64_000);
    const token = required(body.token, 'GitHub token');
    const profile = await githubRequest('/user', token);
    githubSessions.set('default', { token, login: profile.login, connectedAt: new Date().toISOString() });
    return json(response, 200, { connected: true, login: profile.login, tokenStored: false });
  }

  if (request.method === 'DELETE' && url.pathname === '/api/integrations/github/session') {
    githubSessions.delete('default');
    return json(response, 200, { connected: false });
  }

  if (request.method === 'GET' && url.pathname === '/api/integrations/github/repositories') {
    const token = resolveSessionOrEnvironmentToken();
    if (!token) return json(response, 409, { error: 'GITHUB_NOT_CONNECTED', message: 'Önce GitHub geliştirme bağlantısını kurun.' });
    const payload = await githubRequest('/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member', token);
    return json(response, 200, { repositories: payload.map(repositorySummary) });
  }

  if (request.method === 'GET' && url.pathname === '/api/integrations/github/app/status') {
    return json(response, 200, publicAppStatus(await loadGitHubAppConfiguration()));
  }

  const appRepositories = url.pathname.match(/^\/api\/integrations\/github\/app\/installations\/([^/]+)\/repositories$/);
  if (request.method === 'GET' && appRepositories) {
    const app = await requireGitHubApp();
    const installationId = decodeURIComponent(appRepositories[1]);
    const installation = await getInstallation({ appId: app.appId, privateKey: app.privateKey, installationId });
    const repos = await listInstallationRepositories({ appId: app.appId, privateKey: app.privateKey, installationId });
    return json(response, 200, { installation: { id: installation.id, account: installation.account?.login, repositorySelection: installation.repository_selection }, ...repos });
  }

  return json(response, 404, { error: 'NOT_FOUND' });
}

async function buildState() {
  const platform = await platformStore.read();
  const activeProject = await platformStore.getActiveProject();
  const latestRun = activeProject ? await runStore.latest(activeProject.id, activeProject.ref ?? null) : null;
  const cases = await caseStore.readAll();
  const ledgerStatus = await ledger.verify();
  const skills = await catalogForProject(activeProject);
  const assessments = new Map((latestRun?.skillAssessments ?? []).map((item) => [item.id, item]));
  const advisories = await advisoryStore.readAll();
  const fixes = await fixStore.readAll();
  const automations = await scheduler.list(activeProject?.id ?? null);
  const automationRuns = await scheduler.listRuns(null, activeProject?.id ?? null);
  const jobs = await jobManager.list({ projectId: activeProject?.id ?? null, limit: 60 });
  const providerSettings = publicProviderSettings(await providerSettingsStore.read());
  const aiUsage = await aiUsageStore.summary({ projectId: activeProject?.id ?? null });
  const agents = await getAgentStatus();
  const marketAnalyses = (await marketStore.readAll()).filter((item) => item.projectId === activeProject?.id).slice(-100).reverse();
  const agentExecutions = (await agentRuntime.listExecutions({ projectId: activeProject?.id ?? null, limit: 60 })).map(publicExecution);
  const preferences = platform.preferences;
  return {
    platform: {
      version: '0.9.1', mode: 'evidence_first_agent_operations_os',
      active: Boolean(activeRun || activeAdvisory || activeFix || jobs.some((item) => ['queued','running','cancelling'].includes(item.status))),
      operations: { audit: Boolean(activeRun), advisory: Boolean(activeAdvisory), fix: Boolean(activeFix), jobs: jobs.filter((item) => ['queued','running','cancelling'].includes(item.status)).length },
      home: platformHome
    },
    activeProject,
    projects: platform.projects,
    latestRun,
    latestAdvisory: advisories.filter((item) => item.projectId === activeProject?.id).at(-1) ?? null,
    fixProposals: fixes.filter((item) => item.projectId === activeProject?.id).slice(-20).reverse(),
    automations,
    automationProfiles: AUTOMATION_PROFILES,
    automationRuns: automationRuns.slice(0, 100),
    jobs: jobs.map(enrichJob),
    providerSettings,
    aiUsage,
    opportunities: latestRun?.opportunities ?? [],
    opportunitySummary: latestRun?.opportunitySummary ?? null,
    openCases: cases.filter((item) => item.projectId === activeProject?.id && item.branch === activeProject?.ref && !['resolved', 'dismissed'].includes(item.status)),
    ledgerStatus,
    agents,
    integrations: await integrationStatus(agents),
    preferences,
    cloud: cloudStatus(),
    marketWatch: { analyses: marketAnalyses, summary: buildMarketWatchSummary(marketAnalyses) },
    agentRuntime: { version: '0.9.1', executions: agentExecutions.map(summarizeExecution), agents: (await import('../src/agent-runtime/agent-catalog.mjs')).publicAgentCatalog(), tools: toolRegistry.list() },
    skills: skills.map((pack) => ({
      ...pack,
      instructions: undefined,
      manifest: undefined, path: undefined,
      ...(assessments.get(pack.id) ?? {}),
      enabled: activeProject ? activeProject.enabledSkills.includes(pack.id) : pack.enabled
    }))
  };
}

async function createProject(body) {
  const kind = body.kind === 'github' ? 'github' : 'local';
  if (kind === 'local') {
    const rootPath = await validateLocalRepositoryRoot(body.rootPath);
    const baseConfig = await loadProjectConfig(rootPath);
    let ref = 'HEAD';
    let snapshotMode = 'working_tree';
    try {
      const git = new LocalGitRepositoryProvider({ rootPath });
      const metadata = await git.inspect();
      ref = metadata.currentBranch || 'HEAD';
      snapshotMode = body.snapshotMode === 'committed_ref' ? 'committed_ref' : 'working_tree';
    } catch { /* Non-Git local directories remain valid read-only projects. */ }
    return platformStore.addProject({
      name: body.name || baseConfig.displayName,
      kind,
      rootPath,
      ref: body.ref || ref,
      targetBranch: body.targetBranch || (ref === 'HEAD' ? null : ref),
      snapshotMode,
      vertical: body.vertical || baseConfig.vertical,
      mode: 'read_only_audit',
      enabledSkills: body.enabledSkills || baseConfig.enabledSkills,
      releaseGates: body.releaseGates || baseConfig.releaseGates
    });
  }

  const authMode = ['github_app', 'environment_token', 'session_token'].includes(body.authMode) ? body.authMode : 'session_token';
  await validateGitHubProjectAccess({ repository: body.repository, ref: body.ref || 'main', authMode, installationId: body.installationId });
  return platformStore.addProject({
    name: body.name || body.repository,
    kind,
    repository: body.repository,
    ref: body.ref || 'main',
    targetBranch: body.targetBranch || body.ref || 'main',
    authMode,
    installationId: body.installationId || null,
    vertical: body.vertical || 'commerce',
    mode: 'read_only_audit',
    enabledSkills: body.enabledSkills,
    releaseGates: body.releaseGates
  });
}

async function validateGitHubProjectAccess({ repository, ref, authMode, installationId }) {
  const token = await resolveGitHubToken({ authMode, installationId });
  const provider = new GitHubRepositoryProvider({ repository, ref, token, maxFiles: 1, maxTotalBytes: 1_000_000 });
  await githubRequest(`/repos/${encodeRepository(repository)}/branches/${encodeURIComponent(ref)}`, token);
  return provider.repository;
}

async function updateProjectPolicy(projectId, body) {
  const existing = await platformStore.getProject(projectId);
  if (!existing) throw clientError('Project not found');
  const catalog = await catalogForProject(existing);
  const available = new Set(catalog.map((skill) => skill.id));
  const enabledSkills = Array.isArray(body.enabledSkills)
    ? [...new Set(body.enabledSkills.filter((id) => available.has(id)))]
    : existing.enabledSkills;
  const mode = ['read_only_audit', 'draft_pr', 'controlled_autonomy'].includes(body.mode) ? body.mode : existing.mode;
  return platformStore.updateProject(projectId, {
    enabledSkills,
    mode,
    releaseGates: { ...existing.releaseGates, ...(body.releaseGates ?? {}), automaticMerge: false }
  });
}

async function runProjectAudit(project, scope = null) {
  return withMaterializedProject(project, async (rootPath, source) => {
    const repositoryConfig = await loadProjectConfig(rootPath);
    const scopedProject = scope?.skillIds?.length ? { ...project, enabledSkills: scope.skillIds } : project;
    const projectConfig = mergeProjectConfig(repositoryConfig, scopedProject);
    const skillPacks = await skillRegistry.catalog({ projectRoot: rootPath, enabledSkillIds: projectConfig.enabledSkills });
    const run = await runReadOnlyAudit({ rootPath, projectConfig, runStore, ledger, skillPacks });
    run.source = source;
    run.automationScope = scope ? { skillIds: scope.skillIds ?? [], domains: scope.domains ?? [], includePaths: scope.includePaths ?? [], excludePaths: scope.excludePaths ?? [] } : null;
    await runStore.save(run);
    return run;
  });
}

function mergeProjectConfig(repositoryConfig, project) {
  const commerce = project.vertical === 'commerce';
  return normalizeProjectConfig({
    ...repositoryConfig,
    projectId: project.id,
    displayName: project.name,
    vertical: project.vertical,
    operatingMode: project.mode,
    enabledSkills: project.enabledSkills,
    requiredCapabilities: repositoryConfig.requiredCapabilities?.length ? repositoryConfig.requiredCapabilities : commerce ? COMMERCE_REQUIRED_CAPABILITIES : [],
    criticalJourneys: repositoryConfig.criticalJourneys?.length ? repositoryConfig.criticalJourneys : commerce ? COMMERCE_CRITICAL_JOURNEYS : [],
    releaseGates: { ...repositoryConfig.releaseGates, ...project.releaseGates }
  }, project.kind === 'local' ? project.rootPath : appRoot);
}

async function syncCases(run) {
  const branch = run.source?.ref || run.source?.currentBranch || 'working-tree';
  const existingCases = await caseStore.readAll();
  for (const task of run.backlog) {
    const scopedId = branchScopedCaseId(task.id, branch);
    const previous = existingCases.find((item) => item.id === scopedId && item.projectId === run.projectId);
    await caseStore.upsert({
      ...task,
      id: scopedId,
      findingTaskId: task.id,
      branch,
      commitSha: run.source?.commitSha ?? null,
      projectId: run.projectId,
      projectName: run.projectName,
      sourceRunId: run.id,
      status: previous?.status ?? task.status,
      notes: previous?.notes ?? '',
      firstSeenAt: previous?.firstSeenAt ?? run.completedAt,
      lastSeenAt: run.completedAt
    });
  }
}

async function integrationStatus(agentStatuses = null) {
  const app = await loadGitHubAppConfiguration();
  const session = githubSessions.get('default');
  const agents = agentStatuses ?? await getAgentStatus();
  const readyAgents = agents.providers.filter((item) => item.enabled && item.available && item.authenticated);
  return {
    github: {
      session: { connected: Boolean(session), login: session?.login ?? null, persisted: false },
      environmentToken: { configured: Boolean(process.env.DEVCOURT_GITHUB_TOKEN) },
      app: publicAppStatus(app)
    },
    localRepository: { enabled: true },
    n8n: { ...n8nConnector.status(), role: 'notifications_and_business_automation' },
    ai: {
      configured: readyAgents.length > 0,
      providers: agents.providers,
      routing: agents.routing,
      role: 'advisory_and_controlled_sandbox_builder'
    },
    claude: {
      configured: readyAgents.some((item) => item.id?.startsWith('claude_')),
      providers: agents.providers.filter((item) => item.id?.startsWith('claude_')),
      role: 'optional_cloud_ai_provider'
    },
    ollama: {
      configured: readyAgents.some((item) => item.id === 'ollama_local'),
      providers: agents.providers.filter((item) => item.id === 'ollama_local'),
      role: 'local_token_free_ai_provider'
    },
    cloudflare: { configured: Boolean(process.env.CLOUDFLARE_API_TOKEN), role: 'future_remote_sandbox_and_durable_workflows' },
    ga4: ga4Connector.status(),
    crm: readOnlyConnectors.crm.status(),
    marketing: readOnlyConnectors.marketing.status(),
    native: publicConnectorStatus(nativeConnectors)
  };
}

async function catalogForProject(project) {
  const projectRoot = project?.kind === 'local' ? project.rootPath : null;
  return skillRegistry.catalog({ projectRoot, enabledSkillIds: project?.enabledSkills ?? [] });
}

async function getAgentStatus({ force = false } = {}) {
  const now = Date.now();
  if (!force && agentStatusCache.value && now - agentStatusCache.at < 10_000) return agentStatusCache.value;
  const settings = await providerSettingsStore.read();
  const discovered = await discoverAiProviders({ settings }).catch((error) => [{ config: { enabled: false }, status: { id: 'ai', name: 'AI Runtime', available: false, authenticated: false, message: error.message } }]);
  const providers = discovered.map(publicAiProviderStatus);
  const usage = await aiUsageStore.summary({ projectId: (await platformStore.getActiveProject())?.id ?? null });
  const value = {
    providers,
    ready: providers.some((item) => item.enabled && item.available && item.authenticated),
    localReady: providers.some((item) => item.enabled && item.local && item.available && item.authenticated),
    cloudReady: providers.some((item) => item.enabled && !item.local && item.available && item.authenticated),
    routing: settings.routing,
    usage,
    inferenceActive: (await jobManager.list({ status: 'running', limit: 20 })).some((job) => ['advisory','fix'].includes(job.type)),
    statusChecksConsumeInference: false,
    checkedAt: new Date().toISOString()
  };
  agentStatusCache = { at: now, value };
  return value;
}

async function loadRuntimePolicy(project, rootPath = null) {
  const base = rootPath || (project?.kind === 'local' ? project.rootPath : appRoot);
  const preferred = project?.vertical === 'commerce' ? 'cosmoskin-policy.json' : 'default-policy.json';
  const candidates = [path.join(base, 'config', preferred), path.join(base, 'config', 'default-policy.json'), path.join(appRoot, 'config', preferred), path.join(appRoot, 'config', 'default-policy.json')];
  for (const candidate of candidates) {
    try { return JSON.parse(await readFile(candidate, 'utf8')); } catch {}
  }
  throw new Error('DevCourt policy file could not be loaded.');
}

async function materializeProjectForRuntime(project) {
  if (project.kind === 'local') {
    const rootPath = await validateLocalRepositoryRoot(project.rootPath);
    if (project.snapshotMode === 'committed_ref') {
      const provider = new LocalGitRepositoryProvider({ rootPath, ref: project.ref || 'HEAD' });
      const snapshot = await provider.checkoutReadOnly();
      return { rootPath: snapshot.rootPath, source: { kind: 'local_git', ref: snapshot.ref, commitSha: snapshot.commitSha, treeSha: snapshot.treeSha }, cleanup: snapshot.cleanup };
    }
    return { rootPath, source: { kind: 'local_working_tree', ref: project.ref || 'working-tree' }, cleanup: async () => undefined };
  }
  const token = await resolveGitHubToken(project);
  const provider = new GitHubRepositoryProvider({ repository: project.repository, ref: project.ref, token });
  const snapshot = await provider.checkoutReadOnly();
  return { rootPath: snapshot.rootPath, source: { kind: 'github', repository: project.repository, ref: project.ref, commitSha: snapshot.commitSha, treeSha: snapshot.treeSha }, cleanup: snapshot.cleanup };
}

async function withMaterializedProject(project, callback) {
  let snapshot = null;
  try {
    if (project.kind === 'local') {
      const rootPath = await validateLocalRepositoryRoot(project.rootPath);
      if (project.snapshotMode === 'committed_ref') {
        const provider = new LocalGitRepositoryProvider({ rootPath, ref: project.ref || 'HEAD' });
        snapshot = await provider.checkoutReadOnly();
        return await callback(snapshot.rootPath, {
          kind: 'local_git', rootPath: project.rootPath, ref: snapshot.ref,
          provider: snapshot.provider, commitSha: snapshot.commitSha, treeSha: snapshot.treeSha,
          dirtySourceWorkingTree: snapshot.dirtySourceWorkingTree,
          sourceWorkingTreeChanges: snapshot.sourceWorkingTreeChanges
        });
      }
      let metadata = null;
      try { metadata = await new LocalGitRepositoryProvider({ rootPath, ref: project.ref || 'HEAD' }).inspect(); }
      catch { /* Non-Git folder. */ }
      return await callback(rootPath, {
        kind: 'local_working_tree', rootPath,
        ref: metadata?.currentBranch || project.ref || 'working-tree',
        commitSha: metadata?.commitSha ?? null,
        treeSha: metadata?.treeSha ?? null,
        dirty: metadata?.dirty ?? null,
        workingTreeChanges: metadata?.workingTreeChanges ?? null
      });
    }
    const token = await resolveGitHubToken(project);
    const provider = new GitHubRepositoryProvider({ repository: project.repository, ref: project.ref, token });
    snapshot = await provider.checkoutReadOnly();
    return await callback(snapshot.rootPath, {
      kind: 'github', repository: project.repository, ref: project.ref,
      provider: snapshot.provider, treeSha: snapshot.treeSha, commitSha: snapshot.commitSha,
      protectedBranch: snapshot.protectedBranch, files: snapshot.fileCount
    });
  } finally {
    await snapshot?.cleanup?.();
  }
}

async function listProjectBranches(project) {
  if (project.kind === 'github') {
    const token = await resolveGitHubToken(project);
    const provider = new GitHubRepositoryProvider({ repository: project.repository, ref: project.ref, token });
    const result = await provider.listBranches();
    return { ...result, projectId: project.id, targetBranch: project.targetBranch };
  }
  const rootPath = await validateLocalRepositoryRoot(project.rootPath);
  try {
    const provider = new LocalGitRepositoryProvider({ rootPath, ref: project.ref || 'HEAD' });
    const result = await provider.listBranches();
    const metadata = await provider.inspect();
    return {
      ...result, projectId: project.id, snapshotMode: project.snapshotMode, targetBranch: project.targetBranch,
      workingTree: { available: true, value: '__WORKING_TREE__', currentBranch: metadata.currentBranch, dirty: metadata.dirty, changes: metadata.workingTreeChanges }
    };
  } catch (error) {
    return { projectId: project.id, provider: 'local-directory', selectedRef: project.ref, currentBranch: null, branches: [], message: error.message };
  }
}

async function selectProjectBranch(projectId, body) {
  const project = await platformStore.getProject(projectId);
  if (!project) throw clientError('Project not found');
  const requestedRef = required(body.ref, 'ref');
  if (project.kind === 'local' && requestedRef === '__WORKING_TREE__') {
    const rootPath = await validateLocalRepositoryRoot(project.rootPath);
    const provider = new LocalGitRepositoryProvider({ rootPath, ref: project.ref || 'HEAD' });
    const metadata = await provider.inspect();
    const ref = metadata.currentBranch || 'HEAD';
    const updated = await platformStore.updateProject(projectId, { ref, targetBranch: metadata.currentBranch || project.targetBranch, snapshotMode: 'working_tree' });
    await ledger.append({ type: 'project.branch_selected', actor: 'human-operator', caseId: null, payload: { projectId, repository: project.rootPath, ref, targetBranch: updated.targetBranch, commitSha: metadata.commitSha, snapshotMode: 'working_tree', dirty: metadata.dirty } });
    return updated;
  }
  const ref = requestedRef;
  let branchMetadata;
  if (project.kind === 'github') {
    const token = await resolveGitHubToken(project);
    const provider = new GitHubRepositoryProvider({ repository: project.repository, ref, token });
    branchMetadata = await provider.getBranch(ref);
  } else {
    const rootPath = await validateLocalRepositoryRoot(project.rootPath);
    const provider = new LocalGitRepositoryProvider({ rootPath, ref });
    const commitSha = await provider.resolveCommit(ref);
    branchMetadata = { name: ref, commitSha, protected: false };
  }
  const targetBranch = typeof body.targetBranch === 'string' && body.targetBranch.trim()
    ? body.targetBranch.trim()
    : ref.replace(/^origin\//, '');
  const updated = await platformStore.updateProject(projectId, {
    ref,
    targetBranch,
    snapshotMode: project.kind === 'local' ? 'committed_ref' : 'committed_ref'
  });
  await ledger.append({
    type: 'project.branch_selected', actor: 'human-operator', caseId: null,
    payload: { projectId, repository: project.repository ?? project.rootPath, ref, targetBranch, commitSha: branchMetadata.commitSha, protected: branchMetadata.protected }
  });
  return updated;
}

function branchScopedCaseId(taskId, branch) {
  const safeBranch = String(branch).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'working-tree';
  return `${taskId}@${safeBranch}`;
}

async function loadPolicy(project) {
  const candidates = [];
  if (project?.kind === 'local') candidates.push(path.join(project.rootPath, '.devcourt', 'policy.json'));
  candidates.push(path.join(appRoot, 'config', project?.vertical === 'commerce' ? 'cosmoskin-policy.json' : 'default-policy.json'));
  for (const candidate of candidates) {
    try { return JSON.parse(await readFile(candidate, 'utf8')); }
    catch (error) { if (error?.code !== 'ENOENT') throw new Error(`Policy could not be loaded from ${candidate}: ${error.message}`); }
  }
  throw new Error('No DevCourt policy was found');
}

async function runScheduledAutomation(automation, { execution = null } = {}) {
  const project = await platformStore.getProject(automation.projectId);
  if (!project) throw new Error('Scheduled project no longer exists');
  const executionProject = {
    ...project,
    ref: automation.ref || project.ref,
    targetBranch: automation.targetBranch || project.targetBranch,
    snapshotMode: project.kind === 'local' && automation.ref ? 'committed_ref' : project.snapshotMode,
    enabledSkills: automation.scope?.skillIds?.length ? automation.scope.skillIds : project.enabledSkills
  };
  const actions = automation.actions ?? { runAudit: true, runAdvisory: false, createCases: true, sendN8n: true };
  const previousRun = await runStore.latest(executionProject.id, executionProject.ref ?? null);
  let run = null;
  let advisory = null;

  if (actions.runAudit !== false) {
    if (activeRun) throw new Error('Another repository audit is active');
    activeRun = runProjectAudit(executionProject, automation.scope);
    try {
      run = await activeRun;
    } finally { activeRun = null; }
  } else {
    run = await runStore.latest(executionProject.id, executionProject.ref ?? null);
    if (!run) throw new Error('Automation requires a previous branch audit when runAudit is disabled');
  }

  const conditionEvaluation = evaluateAutomationConditions(automation, run, previousRun);
  if (conditionEvaluation.matched && actions.createCases !== false) await syncCases(filterRunForAutomation(run, automation));

  if (actions.runAdvisory && conditionEvaluation.matched) {
    advisory = await executeAdvisory({
      project: executionProject,
      run,
      providerPreference: automation.ai?.providerPreference ?? 'auto',
      allowedSkillIds: automation.scope?.skillIds ?? executionProject.enabledSkills,
      cloudAllowed: automation.ai?.allowCloud === true,
      metadata: { automationId: automation.id, executionId: execution?.id ?? null }
    });
  }

  const result = {
    id: execution?.id ?? run?.id ?? `AUTRESULT-${randomUUID()}`,
    automationId: automation.id,
    projectId: project.id,
    profileId: automation.profileId,
    branch: executionProject.ref,
    run,
    advisory,
    scope: automation.scope,
    actions,
    conditionEvaluation
  };
  await ledger.append({ type: 'automation.completed', actor: 'automation-scheduler', caseId: automation.id, payload: { projectId: project.id, ref: executionProject.ref, runId: run?.id ?? null, advisoryId: advisory?.id ?? null, profileId: automation.profileId } });
  if (actions.sendN8n !== false) void notifyIntegration('automation.completed', { automationId: automation.id, projectId: project.id, profileId: automation.profileId, conditionEvaluation, run: run ? summarizeRunEvent(run) : null, advisory: advisory ? summarizeAdvisoryEvent(advisory) : null });
  return result;
}

function evaluateAutomationConditions(automation, run, previousRun) {
  const conditions = automation.conditions ?? {};
  const severityRank = { low: 1, medium: 2, high: 3, critical: 4 };
  const findings = run?.report?.findings ?? [];
  const minimum = severityRank[conditions.minimumSeverity] ?? 1;
  const qualifying = findings.filter((item) => (severityRank[item.severity] ?? 0) >= minimum);
  const previousCodes = new Set((previousRun?.report?.findings ?? []).map((item) => `${item.code}|${item.file ?? ''}`));
  const newFindings = qualifying.filter((item) => !previousCodes.has(`${item.code}|${item.file ?? ''}`));
  const currentScore = getRunScore(run);
  const previousScore = getRunScore(previousRun);
  const scoreDrop = previousScore === null || currentScore === null ? 0 : Math.max(0, previousScore - currentScore);
  const commitChanged = !previousRun || !run?.source?.commitSha || run.source.commitSha !== previousRun.source?.commitSha;
  const reasons = [];
  if (conditions.onlyNewFindings && !newFindings.length) reasons.push('Yeni eşik üstü bulgu yok');
  if (Number(conditions.scoreDropThreshold) > 0 && previousRun && scoreDrop < Number(conditions.scoreDropThreshold)) reasons.push(`Skor düşüşü ${scoreDrop}; eşik ${conditions.scoreDropThreshold}`);
  if (conditions.changedFilesOnly && !commitChanged) reasons.push('Branch commit’i önceki çalışmayla aynı');
  return {
    matched: reasons.length === 0,
    reasons,
    minimumSeverity: conditions.minimumSeverity ?? 'low',
    qualifyingFindings: qualifying.length,
    newFindings: newFindings.length,
    scoreDrop,
    commitChanged
  };
}

function filterRunForAutomation(run, automation) {
  const domains = new Set(automation.scope?.domains ?? []);
  if (!domains.size) return run;
  return {
    ...run,
    backlog: (run.backlog ?? []).filter((item) => domains.has(item.domain)),
    report: { ...run.report, findings: (run.report?.findings ?? []).filter((item) => domains.has(item.domain)) }
  };
}

function getRunScore(run) {
  const score = run?.report?.scorecard?.overall ?? run?.report?.score ?? run?.score;
  return Number.isFinite(Number(score)) ? Number(score) : null;
}

async function ensureAiJobCapacity() {
  const settings = await providerSettingsStore.read();
  const active = await jobManager.list({ status: 'running', limit: 100 });
  const aiActive = active.filter((job) => ['advisory','fix'].includes(job.type)).length;
  if (aiActive >= settings.routing.maxConcurrentAiJobs) {
    const error = new Error(`AI job capacity reached (${aiActive}/${settings.routing.maxConcurrentAiJobs}). Wait for an active job or increase the routing limit.`);
    error.statusCode = 429;
    error.code = 'AI_JOB_CAPACITY_REACHED';
    throw error;
  }
}

async function executeAuditJob({ project, scope = null, job }) {
  await job.stage('snapshot', 'Seçilen branch snapshot’ı hazırlanıyor.', 8, { branch: project.ref, snapshotMode: project.snapshotMode });
  await job.stage('inventory', 'Repository envanteri ve route haritası çıkarılıyor.', 20);
  const run = await runProjectAudit(project, scope);
  await job.stage('case_sync', 'Bulgular branch’e özel vakalara dönüştürülüyor.', 82, { findings: run.report?.findings?.length ?? 0, backlog: run.backlog?.length ?? 0 });
  await syncCases(run);
  await job.metric('score', run.report?.scorecard?.overall ?? run.report?.score ?? 0);
  await job.metric('findings', run.report?.findings?.length ?? 0);
  await job.metric('cases', run.backlog?.length ?? 0);
  await job.setResultRef({ type: 'run', id: run.id });
  await job.stage('evidence', 'Karar ve kanıt zinciri doğrulanıyor.', 94, { disposition: run.verdict?.disposition ?? run.disposition });
  void notifyIntegration('audit.completed', summarizeRunEvent(run));
  return { runId: run.id, score: run.report?.scorecard?.overall ?? run.report?.score ?? 0, resultRef: { type: 'run', id: run.id } };
}

async function executeAdvisory({ project, run, providerPreference = 'auto', allowedSkillIds = null, cloudAllowed = null, metadata = null, job = null } = {}) {
  return withMaterializedProject(project, async (rootPath) => {
    const settings = await providerSettingsStore.read();
    const effectiveSettings = cloudAllowed === null ? settings : {
      ...settings,
      routing: { ...settings.routing, cloudFallbackEnabled: cloudAllowed === true }
    };
    const packs = await skillRegistry.catalog({ projectRoot: rootPath, enabledSkillIds: allowedSkillIds?.length ? allowedSkillIds : project.enabledSkills });
    const advisory = await runProjectAdvisory({
      project, rootPath, run, skillPacks: packs, providerPreference,
      providerSettings: effectiveSettings,
      usageSummary: await aiUsageStore.summary({ projectId: project.id }),
      usageStore: aiUsageStore,
      jobId: job?.jobId ?? null,
      onProgress: job ? async (stage, message, progress, data) => job.stage(stage, message, progress, data) : null,
      store: advisoryStore,
      ledger
    });
    if (metadata) advisory.metadata = metadata;
    return advisory;
  });
}

async function executeAdvisoryJob({ project, run, providerPreference = 'auto', job }) {
  await job.stage('snapshot', 'Seçilen branch salt okunur olarak hazırlanıyor.', 8, { branch: project.ref });
  const advisory = await executeAdvisory({ project, run, providerPreference, job });
  const selected = advisory.routingDecision?.selectedProviderId ?? advisory.provider;
  await job.setProvider({ provider: selected, model: advisory.providerMetadata?.model ?? advisory.routingDecision?.selectedModel ?? null, routingDecision: advisory.routingDecision });
  await job.metric('costUsd', advisory.providerMetadata?.costUsd ?? 0);
  await job.metric('tokens', advisory.providerMetadata?.usage?.totalTokens ?? 0);
  await job.setResultRef({ type: 'advisory', id: advisory.id });
  void notifyIntegration('advisory.completed', summarizeAdvisoryEvent(advisory));
  return { advisoryId: advisory.id, provider: advisory.provider, resultRef: { type: 'advisory', id: advisory.id } };
}

async function executeFix({ project, courtCase, providerPreference = 'auto', keepWorkspace = true, job = null } = {}) {
  return withMaterializedProject(project, async (rootPath) => {
    const packs = await skillRegistry.catalog({ projectRoot: rootPath, enabledSkillIds: project.enabledSkills });
    const settings = await providerSettingsStore.read();
    return createControlledFixProposal({
      project, sourceRoot: rootPath, courtCase, skillPacks: packs,
      policy: await loadPolicy(project),
      workspacesRoot: path.join(platformHome, 'workspaces'),
      providerPreference,
      providerSettings: settings,
      usageSummary: await aiUsageStore.summary({ projectId: project.id }),
      usageStore: aiUsageStore,
      jobId: job?.jobId ?? null,
      onProgress: job ? async (stage, message, progress, data) => job.stage(stage, message, progress, data) : null,
      onEvent: job ? async (event) => {
        if (event.type === 'tool_call') await job.log('agent', `AI araç çağrısı: ${event.name}`, { turn: event.turn, batch: event.batch, args: event.args });
        if (event.type === 'tool_result') await job.log(event.ok ? 'agent' : 'error', `AI araç sonucu: ${event.name}`, { ok: event.ok, durationMs: event.durationMs, error: event.error ?? null, batch: event.batch });
      } : null,
      store: fixStore,
      ledger,
      keepWorkspace
    });
  });
}

async function executeFixJob({ project, courtCase, providerPreference = 'auto', keepWorkspace = true, job }) {
  await job.stage('case_validation', 'Vaka, branch ve politika bağlamı doğrulanıyor.', 5, { caseId: courtCase.id, branch: courtCase.branch });
  const proposal = await executeFix({ project, courtCase, providerPreference, keepWorkspace, job });
  await job.setProvider({ provider: proposal.provider, model: proposal.providerMetadata?.model ?? null, routingDecision: proposal.routingDecision });
  await job.metric('changedFiles', proposal.changes?.files?.length ?? 0);
  await job.metric('costUsd', proposal.providerMetadata?.costUsd ?? 0);
  await job.metric('tokens', proposal.providerMetadata?.usage?.totalTokens ?? 0);
  await job.metric('verificationPassed', proposal.verification?.every((item) => item.success) ?? false);
  await job.setResultRef({ type: 'fix', id: proposal.id });
  void notifyIntegration('fix.completed', summarizeFixEvent(proposal));
  return { fixProposalId: proposal.id, status: proposal.status, workspace: proposal.workspace, resultRef: { type: 'fix', id: proposal.id } };
}

function publicRoutingDecision(value) {
  if (!value) return null;
  return {
    selectedProviderId: value.selectedProviderId,
    selectedModel: value.selectedModel,
    score: value.score,
    reason: value.reason,
    reasons: value.reasons,
    profile: value.profile,
    candidates: value.candidates,
    rejected: value.rejected,
    executionPlan: value.executionPlan ?? null
  };
}

async function streamJobEvents(request, response, jobId) {
  const current = await jobManager.get(jobId);
  if (!current) return json(response, 404, { error: 'JOB_NOT_FOUND' });
  response.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no'
  });
  const send = (eventName, payload) => {
    if (response.destroyed) return;
    response.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  send('job', current);
  const unsubscribe = jobManager.subscribe(jobId, (job) => {
    send('job', job);
    if (['completed','failed','cancelled','interrupted'].includes(job.status)) {
      send('done', { id: job.id, status: job.status });
      setTimeout(() => response.end(), 100).unref?.();
    }
  });
  const heartbeat = setInterval(() => response.write(': heartbeat\n\n'), 15_000);
  heartbeat.unref?.();
  const close = () => { clearInterval(heartbeat); unsubscribe(); };
  request.once('close', close);
  response.once('close', close);
}


async function retryJob(original) {
  const project = await platformStore.getProject(original.projectId);
  if (!project) throw clientError('Project not found');
  if (original.type === 'fix') {
    const courtCase = (await caseStore.readAll()).find((item) => item.id === original.caseId);
    if (!courtCase) throw clientError('Case not found');
    await ensureAiJobCapacity();
    return jobManager.createAndStart({ ...original, id: undefined, status: undefined, progress: 0, events: [], label: `${original.label} · yeniden deneme`, metadata: { ...(original.metadata ?? {}), retriedFrom: original.id } }, async (job) => executeFixJob({ project, courtCase, providerPreference: original.providerPreference ?? 'auto', keepWorkspace: true, job }));
  }
  if (original.type === 'advisory') {
    const run = await runStore.latest(project.id, project.ref ?? null);
    if (!run) throw clientError('Run an audit before retrying advisory');
    await ensureAiJobCapacity();
    return jobManager.createAndStart({ ...original, id: undefined, status: undefined, progress: 0, events: [], label: `${original.label} · yeniden deneme`, metadata: { ...(original.metadata ?? {}), retriedFrom: original.id } }, async (job) => executeAdvisoryJob({ project, run, providerPreference: original.providerPreference ?? 'auto', job }));
  }
  if (original.type === 'audit') {
    return jobManager.createAndStart({ ...original, id: undefined, status: undefined, progress: 0, events: [], label: `${original.label} · yeniden deneme`, metadata: { ...(original.metadata ?? {}), retriedFrom: original.id } }, async (job) => executeAuditJob({ project, scope: original.metadata?.scope ?? null, job }));
  }
  throw clientError(`Retry is not supported for ${original.type}`);
}

function enrichJob(job) {
  const error = String(job?.error ?? '');
  const remediation = [];
  if (/context|token/i.test(error)) remediation.push('Context Planner ile batch çalıştırmayı kullanın veya provider context ayarını kontrol edin.');
  if (/disabled by user/i.test(error)) remediation.push('AI Sağlayıcıları ekranından gerekli sağlayıcıyı etkinleştirin.');
  if (/fetch failed|connection|not ready|bağlantı/i.test(error)) remediation.push('Sağlayıcı uygulamasını başlatın ve endpoint/model ayarını test edin.');
  if (/branch/i.test(error)) remediation.push('Vakanın kaynak branch’ini proje üzerinde seçin.');
  if (/policy/i.test(error)) remediation.push('Değişiklik kapsamını küçültün; korumalı dosyalar için insan onayı gerekir.');
  return { ...job, remediation };
}

function automationPreviewSummary(automation, next) {
  const cadence = automation.cadence === 'manual' ? 'manuel' : automation.cadence === 'interval' ? `${automation.intervalHours} saatte bir` : automation.cadence;
  return {
    cadence,
    branch: automation.ref,
    skills: automation.scope.skillIds.length,
    domains: automation.scope.domains,
    actions: Object.entries(automation.actions).filter(([,value]) => value === true).map(([key]) => key),
    provider: automation.ai.providerPreference,
    nextRunAt: next?.toISOString() ?? null,
    approvalRequired: automation.actions.requireApproval !== false
  };
}

async function notifyIntegration(event, payload) {
  if (!n8nConnector.status().configured) return { skipped: true };
  try { return await n8nConnector.send(event, payload); }
  catch (error) {
    console.error(JSON.stringify({ level: 'warn', component: 'n8n', event, message: error.message }));
    return { ok: false, error: error.message };
  }
}

function summarizeRunEvent(run) {
  return {
    id: run?.id ?? null,
    projectId: run?.projectId ?? null,
    projectName: run?.projectName ?? null,
    completedAt: run?.completedAt ?? null,
    score: run?.report?.scorecard?.overall ?? run?.report?.score ?? null,
    disposition: run?.disposition ?? run?.verdict?.disposition ?? null,
    releaseRecommendation: run?.releaseRecommendation ?? run?.verdict?.releaseRecommendation ?? null,
    findings: run?.report?.summary ?? null,
    backlogCount: Array.isArray(run?.backlog) ? run.backlog.length : 0
  };
}

function summarizeAdvisoryEvent(advisory) {
  return {
    id: advisory?.id ?? null,
    projectId: advisory?.projectId ?? null,
    sourceRunId: advisory?.sourceRunId ?? null,
    provider: advisory?.provider ?? null,
    completedAt: advisory?.completedAt ?? null,
    recommendationCount: advisory?.result?.recommendations?.length ?? 0,
    executiveSummary: String(advisory?.result?.executiveSummary ?? '').slice(0, 2_000)
  };
}

function summarizeFixEvent(proposal) {
  return {
    id: proposal?.id ?? null,
    projectId: proposal?.projectId ?? null,
    courtCaseId: proposal?.courtCaseId ?? null,
    provider: proposal?.provider ?? null,
    status: proposal?.status ?? null,
    completedAt: proposal?.completedAt ?? null,
    changedFiles: proposal?.changes?.files ?? proposal?.agentReport?.changedFiles ?? [],
    humanApprovalRequired: proposal?.humanApprovalRequired !== false,
    mergeAllowed: proposal?.mergeAllowed === true
  };
}

async function resolveGitHubToken(project) {
  const mode = project.authMode ?? 'session_token';
  if (mode === 'session_token') {
    const token = githubSessions.get('default')?.token;
    if (!token) throw clientError('GitHub session is not connected. Open Integrations and connect a temporary token.');
    return token;
  }
  if (mode === 'environment_token') {
    if (!process.env.DEVCOURT_GITHUB_TOKEN) throw clientError('DEVCOURT_GITHUB_TOKEN is not configured.');
    return process.env.DEVCOURT_GITHUB_TOKEN;
  }
  if (mode === 'github_app') {
    const app = await requireGitHubApp();
    if (!project.installationId) throw clientError('GitHub App installation ID is missing for this project.');
    return (await createInstallationAccessToken({ appId: app.appId, privateKey: app.privateKey, installationId: project.installationId })).token;
  }
  throw clientError('Unsupported GitHub authentication mode');
}

function resolveSessionOrEnvironmentToken() {
  return githubSessions.get('default')?.token || process.env.DEVCOURT_GITHUB_TOKEN || null;
}

async function requireGitHubApp() {
  const app = await loadGitHubAppConfiguration();
  if (!app.configured) throw clientError('GitHub App is not configured. Set App ID and private key environment variables.');
  return app;
}

async function githubRequest(endpoint, token) {
  const response = await fetch(`https://api.github.com${endpoint}`, { headers: githubHeaders(token) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw clientError(payload.message || `GitHub request failed (${response.status})`);
  return payload;
}

async function handleWebhook(request, response) {
  const payload = await readRawBody(request, 1_000_000);
  const secret = process.env.DEVCOURT_GITHUB_WEBHOOK_SECRET;
  const signature = request.headers['x-hub-signature-256'];
  if (!verifyGitHubWebhookSignature({ secret, payload, signature })) return json(response, 401, { error: 'INVALID_WEBHOOK_SIGNATURE' });
  const event = String(request.headers['x-github-event'] ?? 'unknown');
  const delivery = String(request.headers['x-github-delivery'] ?? randomUUID());
  const parsed = JSON.parse(payload.toString('utf8'));
  await ledger.append({ type: `github.webhook.${event}`, actor: 'github-app', caseId: null, payload: { delivery, action: parsed.action ?? null, repository: parsed.repository?.full_name ?? null, installationId: parsed.installation?.id ?? null } });
  return json(response, 202, { accepted: true, delivery });
}

function redirectGitHubSetup(response, url) {
  const installationId = url.searchParams.get('installation_id');
  const target = installationId ? `/#integrations?installation_id=${encodeURIComponent(installationId)}` : '/#integrations';
  response.writeHead(302, { location: target, 'cache-control': 'no-store' });
  response.end();
}

async function serveStatic(response, pathname) {
  const vendorPath = vendorFiles.get(pathname);
  if (vendorPath) {
    const info = await stat(vendorPath).catch(() => null);
    if (!info?.isFile()) return text(response, 503, 'Frontend dependencies are missing. Run npm install, then restart DevCourt.');
    response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' });
    return response.end(await readFile(vendorPath));
  }

  const requested = pathname === '/' ? '/index.html' : pathname;
  let absolute = path.resolve(dashboardRoot, `.${requested}`);
  if (!absolute.startsWith(dashboardRoot)) return text(response, 403, 'Forbidden');
  let info = await stat(absolute).catch(() => null);
  if (!info?.isFile() && !path.extname(requested)) {
    absolute = path.join(dashboardRoot, 'index.html');
    info = await stat(absolute).catch(() => null);
  }
  if (!info?.isFile()) return text(response, 404, 'Not found');
  const cacheControl = path.basename(absolute) === 'index.html' ? 'no-store' : 'no-cache';
  response.writeHead(200, { 'content-type': mime[path.extname(absolute)] ?? 'application/octet-stream', 'cache-control': cacheControl });
  return response.end(await readFile(absolute));
}

function verifyCsrf(request) {
  const hostHeader = request.headers.host ?? '';
  const origin = request.headers.origin;
  if (origin) {
    const parsed = new URL(origin);
    if (parsed.host !== hostHeader) throw forbidden('Cross-origin mutation denied');
  }
  if (request.headers['x-devcourt-csrf'] !== csrfToken) throw forbidden('Invalid DevCourt request token');
}

async function readJsonBody(request, limit) {
  const raw = await readRawBody(request, limit);
  if (!raw.length) return {};
  try { return JSON.parse(raw.toString('utf8')); }
  catch { throw clientError('Request body must be valid JSON'); }
}

async function readRawBody(request, limit) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > limit) throw clientError('Request body too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function applySecurityHeaders(response) {
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('x-frame-options', 'DENY');
  response.setHeader('referrer-policy', 'no-referrer');
  response.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  response.setHeader('content-security-policy', "default-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'");
}

function publicAppStatus(app) {
  return { configured: app.configured, appId: app.appId, slug: app.slug, installUrl: app.installUrl, privateKeyLoaded: Boolean(app.privateKey) };
}

function repositorySummary(repo) {
  return { id: repo.id, fullName: repo.full_name, name: repo.name, private: repo.private === true, defaultBranch: repo.default_branch ?? 'main', archived: repo.archived === true, permissions: repo.permissions ?? null };
}

function encodeRepository(repository) {
  return required(repository, 'repository').split('/').map(encodeURIComponent).join('/');
}

function required(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw clientError(`${label} is required`);
  return value.trim();
}

function priorityRank(priority) {
  return { P0: 0, P1: 1, P2: 2, P3: 3 }[priority] ?? 9;
}

function json(response, status, payload) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(`${JSON.stringify(payload)}\n`);
}

function text(response, status, payload) {
  response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  response.end(payload);
}

function clientError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  error.code = 'INVALID_REQUEST';
  return error;
}

function forbidden(message) {
  const error = new Error(message);
  error.statusCode = 403;
  error.code = 'FORBIDDEN';
  return error;
}

function statusForError(error) { return Number(error?.statusCode) || 500; }
function errorCode(error) { return error?.code || 'INTERNAL_ERROR'; }
