import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { JsonPlatformStore, validateLocalRepositoryRoot } from '../src/platform-store.mjs';

test('persists multiple projects and active selection without secrets', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'devcourt-platform-'));
  const repo = path.join(root, 'repo');
  await mkdir(repo);
  const store = new JsonPlatformStore(path.join(root, 'platform.json'));
  await store.initialize({ id: 'one', name: 'One', kind: 'local', rootPath: repo, vertical: 'commerce' });
  const github = await store.addProject({ id: 'two', name: 'Two', kind: 'github', repository: 'owner/repo', ref: 'main', authMode: 'session_token' });
  await store.setActiveProject(github.id);
  const state = await store.read();
  assert.equal(state.projects.length, 2);
  assert.equal(state.activeProjectId, 'two');
  assert.equal('token' in state.projects[1], false);
});

test('validates local repository paths and rejects filesystem root', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'devcourt-local-'));
  assert.equal(await validateLocalRepositoryRoot(root), await realpath(root));
  await assert.rejects(validateLocalRepositoryRoot(path.parse(root).root), /root cannot be connected/);
});
