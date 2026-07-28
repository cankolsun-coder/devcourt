import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { JsonEntityStore } from '../src/entity-store.mjs';
import { JobManager } from '../src/job-manager.mjs';

test('persists observable job stages, provider choice and result reference',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'devcourt-jobs-'));
  const manager=new JobManager({store:new JsonEntityStore(path.join(dir,'jobs.json'),'jobs')});
  await manager.initialize();
  const job=await manager.createAndStart({type:'fix',label:'Test fix',projectId:'P1'},async(ctx)=>{
    await ctx.stage('workspace_snapshot','Workspace hazırlanıyor',20);
    await ctx.setProvider({provider:'ollama_local',model:'qwen3:8b',routingDecision:{reason:'automatic_policy'}});
    await ctx.stage('verification','Testler çalışıyor',80);
    await ctx.metric('tokens',123);
    await ctx.setResultRef({type:'fix',id:'FIX-1'});
    return {ok:true};
  });
  assert.equal(job.status,'queued');
  let completed;
  for(let i=0;i<50;i+=1){completed=await manager.get(job.id);if(completed.status==='completed')break;await new Promise(r=>setTimeout(r,10));}
  assert.equal(completed.status,'completed');assert.equal(completed.provider,'ollama_local');assert.equal(completed.progress,100);assert.equal(completed.resultRef.id,'FIX-1');assert.ok(completed.events.some(e=>e.stage==='verification'));
});

test('keeps Agent Runtime jobs in human approval state until the operator decides', async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'devcourt-jobs-approval-'));
  const manager=new JobManager({store:new JsonEntityStore(path.join(dir,'jobs.json'),'jobs')});
  await manager.initialize();
  const job=await manager.createAndStart({type:'agent_runtime',label:'Approval test',projectId:'P1'},async(ctx)=>{
    await ctx.stage('court','Court tamamlandı',94);
    return {__jobStatus:'waiting_human',executionId:'EXE-1'};
  });
  let waiting;
  for(let i=0;i<50;i+=1){waiting=await manager.get(job.id);if(waiting.status==='waiting_human')break;await new Promise(r=>setTimeout(r,10));}
  assert.equal(waiting.status,'waiting_human');
  assert.equal(waiting.stage,'human_approval');
  assert.equal(waiting.progress,96);
  await manager.update(job.id,{status:'completed',stage:'delivery',progress:100});
  const completed=await manager.get(job.id);
  assert.equal(completed.status,'completed');
  assert.equal(completed.stage,'delivery');
});
