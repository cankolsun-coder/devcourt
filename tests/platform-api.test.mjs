import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('serves the React operations control plane and core workflow APIs', { timeout: 60_000 }, async (t) => {
  const home = await mkdtemp(path.join(tmpdir(), 'devcourt-api-'));
  const port = 24_000 + Math.floor(Math.random() * 10_000);
  const child = spawn(process.execPath, ['./scripts/serve-platform.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DEVCOURT_HOME: home, DEVCOURT_CLAUDE_BINARY: '__missing_claude__' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });
  await waitForHealth(port, child);

  const bootstrap = await getJson(port, '/api/bootstrap');
  assert.equal(bootstrap.version, '0.9.1');
  const headers = { 'content-type': 'application/json', 'x-devcourt-csrf': bootstrap.csrfToken };
  const state = await getJson(port, '/api/state');
  assert.equal(state.projects.length, 1);
  assert.equal(state.skills.length, 17);
  assert.ok(Array.isArray(state.agentRuntime.agents));
  assert.ok(state.agentRuntime.agents.some((item) => item.id === 'repository'));
  assert.ok(state.agentRuntime.tools.some((item) => item.id === 'browser.fetch'));
  assert.ok(state.agents.providers.length >= 7);
  assert.equal(state.platform.mode, 'evidence_first_agent_operations_os');

  const aiSettings = await getJson(port, '/api/ai/settings');
  assert.equal(aiSettings.settings.providers.claude_code_cli.enabled, false);
  assert.equal(aiSettings.settings.providers.ollama_local.enabled, true);
  assert.equal(aiSettings.settings.providers.lm_studio_local.enabled, false);

  const profiles = await getJson(port, '/api/automation-profiles');
  assert.equal(profiles.profiles.length, 12);
  const initialJobs = await getJson(port, '/api/jobs');
  assert.deepEqual(initialJobs.jobs, []);

  const auditResponse = await fetch(`http://127.0.0.1:${port}/api/audits/run`, {
    method: 'POST', headers, body: JSON.stringify({ projectId: state.activeProject.id })
  });
  assert.equal(auditResponse.status, 201);
  const audit = await auditResponse.json();
  assert.equal(audit.run.skillAssessments.length, 17);
  assert.equal(audit.run.prosecutorReviews.length, 10);
  assert.ok(audit.run.opportunities.length > 0);

  const opportunities = await getJson(port, `/api/opportunities?projectId=${encodeURIComponent(state.activeProject.id)}`);
  assert.equal(opportunities.sourceRunId, audit.run.id);
  assert.ok(opportunities.opportunities.length > 0);
  assert.deepEqual(
    opportunities.opportunities.map((item) => item.id),
    audit.run.opportunities.map((item) => item.id)
  );

  const previewResponse = await fetch(`http://127.0.0.1:${port}/api/automations/preview`, {
    method: 'POST', headers,
    body: JSON.stringify({ projectId: state.activeProject.id, profileId: 'technical-seo', name: 'SEO', cadence: 'weekly', time: '09:30', ref: state.activeProject.ref })
  });
  assert.equal(previewResponse.status, 200);
  const preview = await previewResponse.json();
  assert.equal(preview.automation.profileId, 'technical-seo');
  assert.ok(preview.summary);

  const automationResponse = await fetch(`http://127.0.0.1:${port}/api/automations`, {
    method: 'POST', headers,
    body: JSON.stringify({ projectId: state.activeProject.id, profileId: 'technical-seo', name: 'Weekly SEO', cadence: 'weekly', time: '03:00', timezone: 'Europe/Istanbul' })
  });
  assert.equal(automationResponse.status, 201);

  const cases = await getJson(port, `/api/cases?projectId=${encodeURIComponent(state.activeProject.id)}`);
  assert.ok(cases.cases.length > 0);
  const caseDetail = await getJson(port, `/api/cases/${encodeURIComponent(cases.cases[0].id)}`);
  assert.equal(caseDetail.case.id, cases.cases[0].id);
  assert.ok(Array.isArray(caseDetail.timeline));

  const marketResponse = await fetch(`http://127.0.0.1:${port}/api/market/analyze`, {
    method: 'POST', headers, body: JSON.stringify({ projectId: state.activeProject.id, name: 'Test Serum', ownPrice: 900, offers: [{ seller: 'Rakip', price: 700, referencePrice: 1100, historicalMaxPrice: 850, previousPrice: 850, shippingCost: 0 }] })
  });
  assert.equal(marketResponse.status, 201);
  const market = await marketResponse.json();
  assert.equal(market.analysis.summary.marketPosition, 'above_market');
  assert.ok(market.analysis.anomalies.length > 0);
  const marketState = await getJson(port, `/api/market/products?projectId=${encodeURIComponent(state.activeProject.id)}`);
  assert.equal(marketState.analyses.length, 1);

  const cloud = await getJson(port, '/api/cloud/status');
  assert.equal(cloud.ready, false);
  const ga4 = await getJson(port, '/api/integrations/ga4/status');
  assert.equal(ga4.readOnly, true);

  const prefResponse = await fetch(`http://127.0.0.1:${port}/api/preferences`, { method: 'PATCH', headers, body: JSON.stringify({ theme: 'dark' }) });
  assert.equal(prefResponse.status, 200);
  assert.equal((await prefResponse.json()).preferences.theme, 'dark');

  const ledger = await getJson(port, '/api/ledger/entries');
  assert.equal(ledger.verification.valid, true);

  const asyncAuditResponse = await fetch(`http://127.0.0.1:${port}/api/audits/run`, {
    method: 'POST', headers, body: JSON.stringify({ projectId: state.activeProject.id, async: true })
  });
  assert.equal(asyncAuditResponse.status, 202);
  const asyncAudit = await asyncAuditResponse.json();
  const completedJob = await waitForJob(port, asyncAudit.job.id);
  assert.equal(completedJob.status, 'completed');
  assert.equal(completedJob.progress, 100);
  assert.ok(completedJob.events.length >= 4);

  const htmlResponse = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(htmlResponse.status, 200);
  const html = await htmlResponse.text();
  assert.match(html, /id="root"/);
  assert.match(html, /vendor\/react\.production\.min\.js/);
  assert.match(html, /vendor\/react-dom\.production\.min\.js/);

  const appScript = await readFile(path.join(root, 'apps/web/app.js'), 'utf8');
  for (const symbol of ['function ProvidersPage', 'function FixModal', 'function FixDetailModal', 'function CaseDetailModal', 'function MarketPage', 'function AutomationModal', 'function JobDrawer', 'function AgentRuntimePage']) {
    assert.match(appScript, new RegExp(symbol));
  }
  assert.match(appScript, /batched_fix/);
  assert.match(appScript, /devcourt-theme/);
  assert.match(appScript, /theme-switcher/);
  assert.match(appScript, /\/api\/jobs\/\$\{encodeURIComponent\(job\.id\)\}\/retry/);
  assert.match(appScript, /AI Glass Box/);
  assert.match(appScript, /Rewind Workspace/);
  assert.match(appScript, /Pazar İstihbaratı/);
  assert.match(appScript, /Agent Runtime/);
  assert.match(appScript, /AI Glass Box/);

  const css = await readFile(path.join(root, 'apps/web/styles.css'), 'utf8');
  assert.match(css, /html\[data-theme="dark"\]/);
  assert.match(css, /\.job-drawer/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /\.modal \{/);
});

async function waitForHealth(port, child) {
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  for (let index = 0; index < 100; index += 1) {
    if (child.exitCode !== null) throw new Error(`Platform exited early: ${stderr}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Platform did not start: ${stderr}`);
}

async function getJson(port, pathname) {
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`);
  assert.equal(response.ok, true);
  return response.json();
}

async function waitForJob(port, id) {
  for (let index = 0; index < 100; index += 1) {
    const payload = await getJson(port, `/api/jobs/${encodeURIComponent(id)}`);
    if (['completed', 'failed', 'cancelled'].includes(payload.job.status)) return payload.job;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Job did not finish: ${id}`);
}
