import test from 'node:test';
import assert from 'node:assert/strict';
import { prosecuteAudit } from '../src/prosecutor-engine.mjs';

test('keeps independent domain decisions', () => {
  const report = { findings: [
    { id: 'a', domain: 'security', severity: 'critical', status: 'open' },
    { id: 'b', domain: 'design', severity: 'medium', status: 'open' }
  ] };
  const reviews = prosecuteAudit(report, ['security', 'design', 'commerce']);
  assert.equal(reviews.find((item) => item.role === 'security').decision, 'reject');
  assert.equal(reviews.find((item) => item.role === 'design').decision, 'approve_with_notes');
  assert.equal(reviews.find((item) => item.role === 'commerce').decision, 'approve');
});
