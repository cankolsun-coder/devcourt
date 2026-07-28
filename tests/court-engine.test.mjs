import test from 'node:test';
import assert from 'node:assert/strict';
import policy from '../config/cosmoskin-policy.json' with { type: 'json' };
import courtCase from '../examples/cases/cart-persistence.json' with { type: 'json' };
import { judgeCase } from '../src/court-engine.mjs';

test('approves a fully evidenced medium-risk case', () => {
  const verdict = judgeCase(policy, courtCase);
  assert.equal(verdict.status, 'approved');
  assert.equal(verdict.releaseAllowed, true);
});

test('rejects failed required evidence', () => {
  const failing = structuredClone(courtCase);
  failing.evidence = failing.evidence.map((item) => item.type === 'integration_tests' ? { ...item, status: 'failed' } : item);
  const verdict = judgeCase(policy, failing);
  assert.equal(verdict.status, 'rejected');
  assert.equal(verdict.releaseAllowed, false);
});

test('rejects unresolved critical finding', () => {
  const failing = structuredClone(courtCase);
  failing.findings.push({ severity: 'critical', status: 'open', message: 'Secret exposed' });
  const verdict = judgeCase(policy, failing);
  assert.equal(verdict.status, 'rejected');
});
