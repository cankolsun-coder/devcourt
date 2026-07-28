import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProjectConfig } from '../src/project-config.mjs';

test('normalizes secure project defaults', () => {
  const config = normalizeProjectConfig({ projectId: 'shop', displayName: 'Shop', vertical: 'commerce' }, '.');
  assert.equal(config.operatingMode, 'read_only_audit');
  assert.equal(config.automation.directPush, false);
  assert.equal(config.automation.automaticMerge, false);
});

test('rejects unsupported operating modes', () => {
  assert.throws(() => normalizeProjectConfig({ projectId: 'shop', operatingMode: 'direct_production' }), /operatingMode/);
});
