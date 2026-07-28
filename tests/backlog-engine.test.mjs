import test from 'node:test';
import assert from 'node:assert/strict';
import { createRemediationBacklog } from '../src/backlog-engine.mjs';

test('converts findings into deterministic prioritized tasks', () => {
  const report = {
    project: { id: 'shop' },
    findings: [
      { id: '1', code: 'BROKEN_INTERNAL_LINK', severity: 'high', domain: 'design', status: 'open', message: 'Broken', file: 'index.html' },
      { id: '2', code: 'BROKEN_INTERNAL_LINK', severity: 'high', domain: 'design', status: 'open', message: 'Broken', file: 'shop.html' },
      { id: '3', code: 'IMAGE_ALT_MISSING', severity: 'medium', domain: 'accessibility', status: 'open', message: 'Alt', file: 'index.html' }
    ]
  };
  const first = createRemediationBacklog(report);
  const second = createRemediationBacklog(report);
  assert.equal(first.length, 2);
  assert.equal(first[0].priority, 'P1');
  assert.equal(first[0].id, second[0].id);
  assert.equal(first[0].findingCount, 2);
});
