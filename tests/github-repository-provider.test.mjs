import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { GitHubRepositoryProvider, normalizeRepositoryPath, parseRepositorySlug } from '../src/providers/github-repository-provider.mjs';

const blobs = {
  cfg: JSON.stringify({ schemaVersion: 1, projectId: 'remote-shop', displayName: 'Remote Shop', vertical: 'commerce', operatingMode: 'read_only_audit' }),
  index: '<!doctype html><html lang="tr"><head><title>Remote</title></head><body></body></html>',
  app: 'export const cart = [];',
  test: '// cart test'
};

function fakeFetch(url) {
  if (url.includes('/branches?')) {
    return Promise.resolve(new Response(JSON.stringify([
      { name: 'main', protected: true, commit: { sha: 'commit-main' } },
      { name: 'design/homepage', protected: false, commit: { sha: 'commit-design' } }
    ]), { status: 200, headers: { 'content-type': 'application/json' } }));
  }
  if (url.includes('/branches/')) {
    const branch = decodeURIComponent(url.split('/branches/')[1]);
    return Promise.resolve(new Response(JSON.stringify({ name: branch, protected: branch === 'main', commit: { sha: branch === 'main' ? 'commit-main' : 'commit-design' } }), { status: 200, headers: { 'content-type': 'application/json' } }));
  }
  if (url.includes('/git/trees/')) {
    return Promise.resolve(new Response(JSON.stringify({
      sha: 'tree-sha', truncated: false, tree: [
        { path: '.devcourt/project.json', type: 'blob', mode: '100644', sha: 'cfg', size: blobs.cfg.length },
        { path: 'index.html', type: 'blob', mode: '100644', sha: 'index', size: blobs.index.length },
        { path: 'assets/cart.js', type: 'blob', mode: '100644', sha: 'app', size: blobs.app.length },
        { path: 'tests/cart.test.js', type: 'blob', mode: '100644', sha: 'test', size: blobs.test.length },
        { path: 'assets/product.png', type: 'blob', mode: '100644', sha: 'binary', size: 12 },
        { path: 'unsafe-link', type: 'blob', mode: '120000', sha: 'link', size: 4 }
      ]
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
  }
  const sha = url.split('/').at(-1);
  const content = blobs[sha];
  if (!content) return Promise.resolve(new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 }));
  return Promise.resolve(new Response(JSON.stringify({ encoding: 'base64', content: Buffer.from(content).toString('base64') }), { status: 200 }));
}

test('materializes a private repository through the read-only GitHub API adapter', async () => {
  const provider = new GitHubRepositoryProvider({ repository: 'owner/shop', ref: 'main', token: 'test-token', apiBase: 'https://example.test', fetchImpl: fakeFetch });
  const snapshot = await provider.checkoutReadOnly();
  assert.equal(snapshot.fileCount, 4);
  assert.equal(snapshot.treeSha, 'tree-sha');
  assert.equal(snapshot.commitSha, 'commit-main');
  assert.equal(snapshot.protectedBranch, true);
  assert.equal(await readFile(path.join(snapshot.rootPath, 'assets/cart.js'), 'utf8'), blobs.app);
  await assert.rejects(access(path.join(snapshot.rootPath, 'assets/product.png')));
  await snapshot.cleanup();
  await assert.rejects(access(snapshot.rootPath));
});

test('lists selectable GitHub branches with protection metadata', async () => {
  const provider = new GitHubRepositoryProvider({ repository: 'owner/shop', ref: 'design/homepage', token: 'test-token', apiBase: 'https://example.test', fetchImpl: fakeFetch });
  const result = await provider.listBranches();
  assert.equal(result.branches.length, 2);
  assert.equal(result.branches[1].name, 'design/homepage');
  assert.equal(result.branches[1].current, true);
  assert.equal(result.branches[0].protected, true);
});

test('validates repository slugs and prevents path traversal', () => {
  assert.deepEqual(parseRepositorySlug('https://github.com/acme/shop.git'), { owner: 'acme', repo: 'shop' });
  assert.equal(normalizeRepositoryPath('src/app.js'), 'src/app.js');
  assert.throws(() => normalizeRepositoryPath('../secret'), /Unsafe repository path/);
  assert.throws(() => parseRepositorySlug('owner/repo/extra'), /owner\/name/);
});
