import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const exec = promisify(execFile);
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('selects a local branch, audits its committed snapshot and scopes cases to that branch', { timeout: 60_000 }, async (t) => {
  const repository = await mkdtemp(path.join(tmpdir(), 'devcourt-branch-api-repo-'));
  await git(repository, ['init', '-b', 'main']);
  await git(repository, ['config', 'user.email', 'devcourt@example.test']);
  await git(repository, ['config', 'user.name', 'DevCourt Test']);
  await writeFile(path.join(repository, 'index.html'), '<!doctype html><title>Main</title><a href="/cart.html">Cart</a>');
  await writeFile(path.join(repository, 'cart.html'), '<!doctype html><title>Cart</title>');
  await git(repository, ['add', '.']);
  await git(repository, ['commit', '-m', 'main']);
  await git(repository, ['switch', '-c', 'seo/landing-pages']);
  await writeFile(path.join(repository, 'seo-only.html'), '<!doctype html><title>SEO branch</title>');
  await git(repository, ['add', '.']);
  await git(repository, ['commit', '-m', 'seo branch']);
  const seoSha = (await git(repository, ['rev-parse', 'HEAD'])).trim();
  await git(repository, ['switch', 'main']);

  const home = await mkdtemp(path.join(tmpdir(), 'devcourt-branch-api-home-'));
  const port = 26000 + Math.floor(Math.random() * 8000);
  const child = spawn(process.execPath, ['./scripts/serve-platform.mjs'], {
    cwd: appRoot,
    env: { ...process.env, PORT: String(port), DEVCOURT_HOME: home, DEVCOURT_CLAUDE_BINARY: '__missing_claude__' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(() => { if (child.exitCode === null) child.kill('SIGTERM'); });
  await waitForHealth(port, child);
  const bootstrap = await json(port, '/api/bootstrap');
  const headers = { 'content-type': 'application/json', 'x-devcourt-csrf': bootstrap.csrfToken };

  const projectResponse = await fetch(`http://127.0.0.1:${port}/api/projects`, {
    method: 'POST', headers,
    body: JSON.stringify({ kind: 'local', name: 'Branch Shop', rootPath: repository, vertical: 'commerce' })
  });
  assert.equal(projectResponse.status, 201);
  const { project } = await projectResponse.json();
  assert.equal(project.ref, 'main');
  assert.equal(project.snapshotMode, 'working_tree');

  const branchCatalog = await json(port, `/api/projects/${encodeURIComponent(project.id)}/branches`);
  assert.ok(branchCatalog.branches.some((item) => item.name === 'seo/landing-pages'));
  assert.equal(branchCatalog.workingTree.currentBranch, 'main');

  const selectResponse = await fetch(`http://127.0.0.1:${port}/api/projects/${encodeURIComponent(project.id)}/branch`, {
    method: 'PATCH', headers,
    body: JSON.stringify({ ref: 'seo/landing-pages', targetBranch: 'seo/landing-pages' })
  });
  assert.equal(selectResponse.status, 200);
  const selected = await selectResponse.json();
  assert.equal(selected.project.ref, 'seo/landing-pages');
  assert.equal(selected.project.snapshotMode, 'committed_ref');

  const auditResponse = await fetch(`http://127.0.0.1:${port}/api/audits/run`, {
    method: 'POST', headers,
    body: JSON.stringify({ projectId: project.id })
  });
  const audit = await auditResponse.json();
  assert.equal(auditResponse.status, 201, JSON.stringify(audit));
  assert.equal(audit.run.source.ref, 'seo/landing-pages');
  assert.equal(audit.run.source.commitSha, seoSha);
  assert.equal((await git(repository, ['branch', '--show-current'])).trim(), 'main');

  const cases = await json(port, `/api/cases?projectId=${encodeURIComponent(project.id)}&branch=${encodeURIComponent('seo/landing-pages')}`);
  assert.ok(cases.cases.length > 0);
  assert.ok(cases.cases.every((item) => item.branch === 'seo/landing-pages'));
});

async function git(root, args) {
  const result = await exec('git', ['-C', root, ...args], { encoding: 'utf8' });
  return result.stdout;
}

async function waitForHealth(port, child) {
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  for (let index = 0; index < 100; index += 1) {
    if (child.exitCode !== null) throw new Error(`Platform exited early: ${stderr}`);
    try { const response = await fetch(`http://127.0.0.1:${port}/api/health`); if (response.ok) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Platform did not start: ${stderr}`);
}

async function json(port, pathname) {
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`);
  assert.equal(response.ok, true);
  return response.json();
}
