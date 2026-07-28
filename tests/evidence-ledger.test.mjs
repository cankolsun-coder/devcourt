import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { FileEvidenceLedger } from '../src/evidence-ledger.mjs';

test('creates and verifies a tamper-evident evidence chain', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'devcourt-ledger-'));
  const file = path.join(root, 'ledger.jsonl');
  const ledger = new FileEvidenceLedger(file);
  await ledger.append({ type: 'audit.started', actor: 'orchestrator', caseId: 'AUD-1', payload: { project: 'shop' } });
  await ledger.append({ type: 'audit.completed', actor: 'judge', caseId: 'AUD-1', payload: { score: 81 } });
  const verification = await ledger.verify();
  assert.equal(verification.valid, true);
  assert.equal(verification.entries, 2);
  assert.match(verification.headHash, /^[a-f0-9]{64}$/);
});

test('detects altered evidence payloads', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'devcourt-ledger-tamper-'));
  const file = path.join(root, 'ledger.jsonl');
  const ledger = new FileEvidenceLedger(file);
  await ledger.append({ type: 'test.result', actor: 'qa', payload: { passed: 24 } });
  const raw = await readFile(file, 'utf8');
  await writeFile(file, raw.replace('"passed":24', '"passed":25'), 'utf8');
  const verification = await ledger.verify();
  assert.equal(verification.valid, false);
  assert.ok(verification.errors.some((item) => item.code === 'ENTRY_HASH_MISMATCH'));
});
