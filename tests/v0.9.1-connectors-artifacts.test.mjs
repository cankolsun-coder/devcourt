import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BrevoConnector } from '../src/integrations/brevo-connector.mjs';
import { ShopifyConnector } from '../src/integrations/shopify-connector.mjs';
import { SearchConsoleConnector } from '../src/integrations/search-console-connector.mjs';
import { GoogleAdsConnector } from '../src/integrations/google-ads-connector.mjs';
import { MetaAdsConnector } from '../src/integrations/meta-ads-connector.mjs';
import { IyzicoConnector } from '../src/integrations/iyzico-connector.mjs';
import { SupabaseConnector } from '../src/integrations/supabase-connector.mjs';
import { BrowserAutomationService } from '../src/integrations/browser-automation.mjs';
import { ChangeArtifactStore } from '../src/agent-runtime/change-artifact-store.mjs';
import { DeliveryService } from '../src/agent-runtime/delivery-service.mjs';

function jsonResponse(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });
}

function fakeFetch(handler) { return async (url, options = {}) => handler(new URL(url), options); }

test('Brevo native connector calls v3 account endpoint with api-key auth', async () => {
  let seen;
  const connector = new BrevoConnector({ apiKey: 'secret', fetchImpl: fakeFetch((url, options) => { seen = { url, options }; return jsonResponse({ email: 'x@example.com', companyName: 'COSMOSKIN' }); }) });
  const result = await connector.test();
  assert.equal(result.ok, true);
  assert.equal(seen.url.pathname, '/v3/account');
  assert.equal(seen.options.headers['api-key'], 'secret');
});

test('Shopify native connector executes Admin GraphQL against selected API version', async () => {
  let seen;
  const connector = new ShopifyConnector({ shop: 'cosmoskin', accessToken: 'shpat_secret', apiVersion: '2026-07', fetchImpl: fakeFetch((url, options) => { seen = { url, options }; return jsonResponse({ data: { shop: { name: 'COSMOSKIN' } } }); }) });
  const result = await connector.test();
  assert.equal(result.shop.name, 'COSMOSKIN');
  assert.equal(seen.url.pathname, '/admin/api/2026-07/graphql.json');
  assert.equal(seen.options.headers['X-Shopify-Access-Token'], 'shpat_secret');
});

test('Search Console connector posts Search Analytics query to official endpoint', async () => {
  let seen;
  const connector = new SearchConsoleConnector({ siteUrl: 'https://cosmoskin.com.tr/', accessToken: 'google-token', fetchImpl: fakeFetch((url, options) => { seen = { url, options }; return jsonResponse({ rows: [{ keys: ['cosmoskin'], clicks: 10 }] }); }) });
  const result = await connector.querySearchAnalytics({ startDate: '2026-07-01', endDate: '2026-07-27', dimensions: ['query'] });
  assert.equal(result.data.rows[0].clicks, 10);
  assert.match(seen.url.pathname, /searchAnalytics\/query$/);
  assert.equal(seen.options.headers.authorization, 'Bearer google-token');
});

test('Google Ads connector sends developer-token and OAuth headers', async () => {
  let seen;
  const connector = new GoogleAdsConnector({ developerToken: 'dev-token', customerId: '123-456-7890', accessToken: 'oauth-token', fetchImpl: fakeFetch((url, options) => { seen = { url, options }; return jsonResponse({ resourceNames: ['customers/123'] }); }) });
  const result = await connector.test();
  assert.deepEqual(result.accessibleCustomers, ['customers/123']);
  assert.match(seen.url.pathname, /customers:listAccessibleCustomers$/);
  assert.equal(seen.options.headers['developer-token'], 'dev-token');
  assert.equal(seen.options.headers.authorization, 'Bearer oauth-token');
});

test('Meta Ads connector calls Graph API insights with account id', async () => {
  let seen;
  const connector = new MetaAdsConnector({ accessToken: 'meta-token', adAccountId: 'act_123', fetchImpl: fakeFetch((url) => { seen = url; return jsonResponse({ data: [{ campaign_id: '1', spend: '10' }] }); }) });
  const result = await connector.insights({ datePreset: 'last_7d' });
  assert.equal(result.data.data[0].campaign_id, '1');
  assert.equal(seen.pathname, '/v25.0/123/insights');
  assert.equal(seen.searchParams.get('access_token'), 'meta-token');
});

test('iyzico connector creates IYZWSv2 HMAC authorization and reporting request', async () => {
  let seen;
  const connector = new IyzicoConnector({ apiKey: 'api-key', secretKey: 'secret-key', fetchImpl: fakeFetch((url, options) => { seen = { url, options }; return jsonResponse({ status: 'success', paymentId: '123' }); }) });
  const result = await connector.reportingDetails({ paymentId: '123' });
  assert.equal(result.data.paymentId, '123');
  assert.equal(seen.url.pathname, '/v2/reporting/payment/details');
  assert.match(seen.options.headers.authorization, /^IYZWSv2 /);
  assert.ok(seen.options.headers['x-iyzi-rnd']);
});

test('Supabase connector uses PostgREST Data API read-only access', async () => {
  let seen;
  const connector = new SupabaseConnector({ url: 'https://project.supabase.co', key: 'service-key', fetchImpl: fakeFetch((url, options) => { seen = { url, options }; return jsonResponse([{ id: 1 }]); }) });
  const result = await connector.readTable('orders', { select: 'id,status', limit: 10 });
  assert.equal(result.rows[0].id, 1);
  assert.equal(seen.url.pathname, '/rest/v1/orders');
  assert.equal(seen.url.searchParams.get('select'), 'id,status');
  assert.equal(seen.options.headers.apikey, 'service-key');
});

test('Browser Agent runs real automation contract with injected Playwright runtime', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'devcourt-browser-test-'));
  const calls = [];
  const fakePlaywright = {
    chromium: { launch: async () => ({
      newContext: async () => ({
        tracing: { start: async () => calls.push('trace-start'), stop: async ({ path }) => { calls.push(`trace:${path}`); } },
        newPage: async () => ({
          goto: async (url) => calls.push(`goto:${url}`),
          title: async () => 'COSMOSKIN',
          screenshot: async ({ path }) => { calls.push(`screenshot:${path}`); },
          locator: () => ({ isVisible: async () => true, innerText: async () => 'COSMOSKIN', click: async () => calls.push('click'), fill: async () => calls.push('fill'), press: async () => calls.push('press'), filter: () => ({ count: async () => 1 }) }),
          waitForTimeout: async () => {},
          url: () => 'https://cosmoskin.com.tr/',
          locatorBody: null
        }),
        close: async () => {}
      }),
      close: async () => {}
    }) }
  };
  const browser = new BrowserAutomationService({ allowedHosts: ['cosmoskin.com.tr'], artifactRoot: root, playwright: fakePlaywright });
  const result = await browser.run({ url: 'https://cosmoskin.com.tr/', steps: [{ action: 'assert_title' }], capture: true, trace: true });
  assert.equal(result.ok, true);
  assert.equal(result.title, 'COSMOSKIN');
  assert.ok(result.screenshot);
  assert.ok(calls.some((item) => item.startsWith('goto:')));
  await rm(root, { recursive: true, force: true });
});

test('Change Artifact Store persists before/after snapshots and manifest', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'devcourt-artifacts-test-'));
  const store = new ChangeArtifactStore({ root });
  const result = await store.persistExecution({
    execution: { id: 'EXE-test', projectId: 'PRJ-1', branch: 'main', targetBranch: 'main', commitSha: 'abc' },
    proposal: { id: 'FIX-test', workspace: { rootPath: '/tmp/workspace', retained: true }, diff: { patch: '+after', files: [{ path: 'src/app.js', status: 'modified', before: 'before', after: 'after' }] } }
  });
  const manifest = await store.getManifest('EXE-test');
  const before = await store.readFileArtifact('EXE-test', 'src/app.js', 'before');
  const after = await store.readFileArtifact('EXE-test', 'src/app.js', 'after');
  assert.equal(manifest.files.length, 1);
  assert.equal(before.content, 'before');
  assert.equal(after.content, 'after');
  assert.ok(await readFile(result.manifestPath, 'utf8'));
  await rm(root, { recursive: true, force: true });
});

test('GitHub delivery exposes explicit commit, push and PR transaction steps', async () => {
  const calls = [];
  const service = new DeliveryService({ fetchImpl: async (url, options = {}) => {
    calls.push({ url: new URL(url), options });
    const pathName = decodeURIComponent(new URL(url).pathname);
    if (pathName.endsWith('/git/ref/heads/main')) return jsonResponse({ object: { sha: 'base-sha' } });
    if (pathName.endsWith('/git/ref/heads/devcourt/case')) return new Response('{}', { status: 404 });
    if (pathName.endsWith('/git/commits/base-sha')) return jsonResponse({ tree: { sha: 'base-tree' } });
    if (pathName.endsWith('/git/trees')) return jsonResponse({ sha: 'tree-sha' });
    if (pathName.endsWith('/git/commits')) return jsonResponse({ sha: 'commit-sha', html_url: 'https://github.com/acme/site/commit/commit-sha' });
    if (pathName.endsWith('/git/refs')) return jsonResponse({ ref: 'refs/heads/devcourt/case', object: { sha: 'commit-sha' } });
    if (pathName.endsWith('/pulls')) return jsonResponse({ number: 42, html_url: 'https://github.com/acme/site/pull/42', state: 'open' });
    throw new Error(`Unexpected endpoint: ${pathName}`);
  } });
  const delivery = await service.createGitHubPullRequest({ repository: 'acme/site', token: 'token', base: 'main', head: 'devcourt/case', title: 'DevCourt test', body: 'body', diff: { files: [{ path: 'src/app.js', status: 'modified', after: 'next' }] } });
  assert.deepEqual(delivery.steps.map((step) => step.id), ['resolve_base','check_head','create_tree','create_commit','push_branch','create_pr']);
  assert.equal(delivery.commit.sha, 'commit-sha');
  assert.equal(delivery.push.ref, 'refs/heads/devcourt/case');
  assert.equal(delivery.pullRequest.number, 42);
  assert.equal(calls.length, 7);
});
