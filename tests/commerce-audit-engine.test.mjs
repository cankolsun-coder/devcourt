import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditCommerceRepository } from '../src/commerce-audit-engine.mjs';
import { loadProjectConfig } from '../src/project-config.mjs';

const fixture = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/commerce-site');

test('produces commerce inventory, findings and scorecard', async () => {
  const config = await loadProjectConfig(fixture);
  const report = await auditCommerceRepository(fixture, config);
  assert.equal(report.project.id, 'fixture-shop');
  assert.ok(report.inventory.htmlPages >= 2);
  assert.ok(report.findings.some((item) => item.code === 'BROKEN_INTERNAL_LINK'));
  assert.ok(report.findings.some((item) => item.code === 'REQUIRED_CAPABILITY_NOT_DETECTED'));
  assert.ok(report.findings.some((item) => item.code === 'CRITICAL_JOURNEY_NOT_EVIDENCED'));
  assert.ok(report.scorecard.overall >= 0 && report.scorecard.overall <= 100);
  assert.match(report.fingerprint, /^[a-f0-9]{64}$/);
});
