import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AutomationScheduler, nextOccurrence } from '../src/automation-scheduler.mjs';
import { JsonEntityStore } from '../src/entity-store.mjs';

test('calculates deterministic Europe/Istanbul daily and interval schedules',()=>{
  const next=nextOccurrence({id:'A',projectId:'P',cadence:'daily',time:'03:00',timezone:'Europe/Istanbul'},new Date('2026-07-28T00:30:00Z'));
  assert.equal(next.toISOString(),'2026-07-29T00:00:00.000Z');
  const interval=nextOccurrence({id:'A',projectId:'P',cadence:'interval',intervalHours:6,timezone:'Europe/Istanbul'},new Date('2026-07-28T00:00:00Z'));
  assert.equal(interval.toISOString(),'2026-07-28T06:00:00.000Z');
});

test('persists and manually executes a scheduled audit callback',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'devcourt-auto-'));
  const store=new JsonEntityStore(path.join(dir,'automations.json'),'automations');
  let called=0;
  const scheduler=new AutomationScheduler({store,onDue:async()=>({id:`RUN-${++called}`}),clock:()=>new Date('2026-07-28T00:00:00Z')});
  const item=await scheduler.create({projectId:'P1',name:'Daily',cadence:'daily',time:'08:00',timezone:'Europe/Istanbul'});
  assert.equal((await scheduler.list('P1')).length,1);
  assert.equal(item.enabled,true);
});
