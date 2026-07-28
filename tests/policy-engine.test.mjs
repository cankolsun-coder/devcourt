import test from 'node:test';
import assert from 'node:assert/strict';
import policy from '../config/cosmoskin-policy.json' with { type: 'json' };
import { evaluateChangeRequest } from '../src/policy-engine.mjs';

test('denies environment files', () => {
  const result = evaluateChangeRequest(policy, { risk: 'low', files: ['.env'], commands: ['npm test'] });
  assert.equal(result.accepted, false);
  assert.ok(result.blockers.some((item) => item.code === 'DENIED_PATH'));
});

test('protected commerce paths require human approval', () => {
  const result = evaluateChangeRequest(policy, { risk: 'medium', files: ['src/payment/capture.js'], commands: ['npm test'] });
  assert.equal(result.accepted, true);
  assert.equal(result.humanApprovalRequired, true);
  assert.ok(result.warnings.some((item) => item.code === 'PROTECTED_PATH'));
});

test('blocks commands outside allowlist', () => {
  const result = evaluateChangeRequest(policy, { risk: 'low', files: ['src/app.js'], commands: ['bash deploy.sh'] });
  assert.equal(result.accepted, false);
  assert.ok(result.blockers.some((item) => item.code === 'COMMAND_NOT_ALLOWLISTED'));
});
