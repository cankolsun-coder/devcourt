import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { LocalGitRepositoryProvider, normalizeGitRef } from '../src/providers/local-git-repository-provider.mjs';

const exec = promisify(execFile);

test('lists branches and materializes a selected local branch without switching the source checkout', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'devcourt-git-branch-'));
  await git(root, ['init', '-b', 'main']);
  await git(root, ['config', 'user.email', 'devcourt@example.test']);
  await git(root, ['config', 'user.name', 'DevCourt Test']);
  await writeFile(path.join(root, 'branch.txt'), 'main\n');
  await git(root, ['add', 'branch.txt']);
  await git(root, ['commit', '-m', 'main']);
  await git(root, ['switch', '-c', 'design/homepage']);
  await writeFile(path.join(root, 'branch.txt'), 'design\n');
  await git(root, ['commit', '-am', 'design']);
  await git(root, ['switch', 'main']);

  const provider = new LocalGitRepositoryProvider({ rootPath: root, ref: 'design/homepage' });
  const catalog = await provider.listBranches();
  assert.equal(catalog.currentBranch, 'main');
  assert.ok(catalog.branches.some((item) => item.name === 'design/homepage'));

  const snapshot = await provider.checkoutReadOnly();
  assert.equal(await readFile(path.join(snapshot.rootPath, 'branch.txt'), 'utf8'), 'design\n');
  assert.equal((await git(root, ['branch', '--show-current'])).trim(), 'main');
  assert.match(snapshot.commitSha, /^[a-f0-9]{40}$/);
  await snapshot.cleanup();
});

test('rejects unsafe branch names before invoking Git', () => {
  assert.equal(normalizeGitRef('feature/seo-audit'), 'feature/seo-audit');
  assert.throws(() => normalizeGitRef('--upload-pack=evil'), /Unsupported/);
  assert.throws(() => normalizeGitRef('../secret'), /Unsupported/);
});

async function git(root, args) {
  const result = await exec('git', ['-C', root, ...args], { encoding: 'utf8' });
  return result.stdout;
}
