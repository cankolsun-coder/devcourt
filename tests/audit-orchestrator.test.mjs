import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProjectConfig } from '../src/project-config.mjs';
import { FileEvidenceLedger } from '../src/evidence-ledger.mjs';
import { JsonRunStore } from '../src/run-store.mjs';
import { runReadOnlyAudit } from '../src/audit-orchestrator.mjs';

const fixture = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/commerce-site');

test('runs the full read-only court pipeline and persists evidence', async () => {
  const data = await mkdtemp(path.join(tmpdir(), 'devcourt-run-'));
  const config = await loadProjectConfig(fixture);
  const ledger = new FileEvidenceLedger(path.join(data, 'ledger.jsonl'));
  const store = new JsonRunStore(path.join(data, 'runs.json'));
  const run = await runReadOnlyAudit({ rootPath: fixture, projectConfig: config, ledger, runStore: store });
  assert.equal(run.status, 'completed');
  assert.ok(run.backlog.length > 0);
  assert.equal(run.prosecutorReviews.length, 10);
  assert.equal(run.skillAssessments.length, 10);
  assert.equal(run.evidenceLedger.valid, true);
  assert.equal((await store.readAll()).length, 1);
  assert.ok((await ledger.readAll()).length >= 10);
});
