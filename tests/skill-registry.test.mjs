import test from 'node:test';
import assert from 'node:assert/strict';
import { assessSkills, SKILL_REGISTRY } from '../src/skill-registry.mjs';

test('assesses every professional audit skill independently', () => {
  const report = { scorecard: { dimensions: { commerce: 80, seo: 70, crm: 100, design: 90, accessibility: 85, security: 100, testing: 95, performance: 60, debugging: 75, quality: 80, operations: 100 } }, findings: [{ domain: 'seo', severity: 'high', code: 'SITEMAP_MISSING', file: null }] };
  const skills = assessSkills(report);
  assert.equal(skills.length, SKILL_REGISTRY.length);
  assert.equal(skills.find((item) => item.id === 'seo').status, 'needs_attention');
  assert.equal(skills.find((item) => item.id === 'crm').status, 'healthy');
});
