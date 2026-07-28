import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSkillGraph, buildRuntimePlan } from '../src/agent-runtime/skill-graph.mjs';
import { ToolApprovalRequiredError, ToolRegistry } from '../src/agent-runtime/tool-registry.mjs';
import { buildCourtInput, buildIndependentReview, buildRuntimeEvidence } from '../src/agent-runtime/runtime-analysis.mjs';
import { DeliveryService } from '../src/agent-runtime/delivery-service.mjs';

const skills = [
  { id: 'technical-seo', displayName: 'Technical SEO', version: '1.0.0', enabled: true, modes: ['audit', 'advisory', 'fix'], domains: ['seo'] },
  { id: 'analytics-measurement', displayName: 'Analytics', version: '1.0.0', enabled: true, modes: ['audit', 'advisory', 'fix'], domains: ['analytics', 'seo'] },
  { id: 'commerce-architect', displayName: 'Commerce', version: '1.0.0', enabled: true, modes: ['audit', 'advisory', 'fix'], domains: ['commerce'] }
];

test('builds a dependency-aware multi-agent skill graph', () => {
  const graph = buildSkillGraph({
    courtCase: { id: 'CASE-1', domain: 'seo', risk: 'medium' },
    skillPacks: skills,
    integrations: { ga4: { configured: true }, browser: true, market: true }
  });
  assert.ok(graph.nodes.some((item) => item.id === 'agent:analytics'));
  assert.ok(graph.nodes.some((item) => item.id === 'agent:browser'));
  assert.ok(graph.nodes.some((item) => item.id === 'skill:technical-seo'));
  assert.ok(graph.nodes.some((item) => item.id === 'repository-agent'));
  assert.ok(graph.nodes.some((item) => item.id === 'independent-review'));
  assert.ok(graph.nodes.some((item) => item.id === 'court'));
  assert.ok(graph.executionGroups.length >= 5);
});

test('requires human approval for external tools unless explicitly enabled', async () => {
  const registry = new ToolRegistry();
  registry.register({ id: 'external.test', name: 'External', description: 'test', risk: 'external', capabilities: ['test'], handler: async () => ({ ok: true }) });
  await assert.rejects(() => registry.execute('external.test', {}, {}), ToolApprovalRequiredError);
  assert.deepEqual(await registry.execute('external.test', {}, { allowExternalTools: true }), { ok: true });
});

test('produces explicit court evidence from a controlled fix', () => {
  const proposal = {
    status: 'evidence_ready',
    changes: { count: 1, files: ['src/example.js'] },
    verificationCommands: ['npm test'],
    verification: [{ command: 'npm test', success: true }],
    workspace: { retained: true },
    diff: { files: [{ path: 'src/example.js', status: 'modified' }], patch: '--- a/src/example.js\n+++ b/src/example.js' },
    statement: 'Test başarılı.'
  };
  const review = { decision: 'approve', issues: [] };
  const input = buildCourtInput({ courtCase: { id: 'CASE-2', risk: 'medium', domain: 'seo' }, proposal, review, evidence: [] });
  assert.equal(input.changeRequest.files.length, 1);
  assert.equal(input.evidence.find((item) => item.type === 'unit_tests').status, 'passed');
  assert.equal(input.evidence.find((item) => item.type === 'rollback_plan').status, 'passed');
  assert.equal(input.prosecutorReviews.length >= 2, true);
});

test('builds verification evidence and does not invent missing CRM data', async () => {
  const evidence = await buildRuntimeEvidence({
    courtCase: { id: 'CASE-3', domain: 'crm', risk: 'medium' },
    plan: { graph: { nodes: [{ type: 'agent', agent: 'crm' }] } },
    project: { id: 'PRJ-1' }
  });
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0].type, 'crm');
  assert.equal(evidence[0].status, 'missing');
});

test('delivery service creates a GitHub branch, commit and pull request in order', async () => {
  const calls = [];
  const responses = [
    { object: { sha: 'BASE123' } },
    {},
    { tree: { sha: 'BASETREE' } },
    { tree: { sha: 'TREE123' } },
    { sha: 'COMMIT123' },
    {},
    { number: 42, html_url: 'https://github.com/acme/shop/pull/42', state: 'open' }
  ];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, options });
    const payload = responses.shift();
    return { ok: true, status: 200, async json() { return payload; } };
  };
  const service = new DeliveryService({ fetchImpl });
  const result = await service.createGitHubPullRequest({
    repository: 'acme/shop', token: 'token', base: 'main', head: 'devcourt/case-1', title: 'DevCourt fix', body: 'body',
    diff: { files: [{ path: 'src/a.js', status: 'modified', after: 'console.log(1);' }] }
  });
  assert.equal(result.pullRequest.number, 42);
  assert.equal(calls.length, 7);
  assert.match(calls[2].url, /git\/commits\/BASE123$/);
  assert.match(calls[6].url, /\/pulls$/);
});

test('builds a complete runtime plan with human approval gate for high risk', () => {
  const plan = buildRuntimePlan({
    courtCase: { id: 'CASE-4', domain: 'commerce', risk: 'high', title: 'Checkout fix', affectedFiles: ['src/checkout.js'] },
    project: { id: 'PRJ-1', name: 'COSMOSKIN', kind: 'github', ref: 'development', targetBranch: 'main' },
    skillPacks: skills,
    integrations: { ga4: { configured: true }, browser: true, market: true },
    policy: { humanApprovalRisks: ['high', 'critical'] }
  });
  assert.equal(plan.safety.humanApprovalRequired, true);
  assert.ok(plan.graph.nodes.some((item) => item.id === 'human-approval'));
  assert.equal(plan.graph.nodes.at(-1).id, 'completed');
});
