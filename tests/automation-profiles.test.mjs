import test from 'node:test';
import assert from 'node:assert/strict';
import { AUTOMATION_PROFILES } from '../src/automation-profiles.mjs';
import { normalizeAutomation, nextOccurrence } from '../src/automation-scheduler.mjs';

test('ships professional section-specific automation profiles',()=>{
  for(const id of ['design-quality','technical-seo','crm-lifecycle','commerce-integrity','security','performance','growth-campaign'])assert.ok(AUTOMATION_PROFILES.some(p=>p.id===id));
  assert.ok(AUTOMATION_PROFILES.every(p=>p.skillIds.length&&p.domains.length));
});

test('supports once and monthly schedules with branch, scope, actions and provider policy',()=>{
  const once=normalizeAutomation({id:'A1',projectId:'P1',profileId:'technical-seo',cadence:'once',startAt:'2026-08-01T06:00:00.000Z',ref:'seo/phase',providerPreference:'ollama_local',runAdvisory:true});
  assert.equal(nextOccurrence(once,new Date('2026-07-28T00:00:00Z')).toISOString(),'2026-08-01T06:00:00.000Z');
  assert.equal(once.ref,'seo/phase');assert.equal(once.ai.providerPreference,'ollama_local');assert.equal(once.actions.runAdvisory,true);
  const monthly=normalizeAutomation({id:'A2',projectId:'P1',profileId:'design-quality',cadence:'monthly',dayOfMonth:5,time:'09:00',timezone:'Europe/Istanbul'});
  assert.equal(monthly.scope.skillIds.includes('design-system'),true);assert.equal(monthly.dayOfMonth,5);
});
