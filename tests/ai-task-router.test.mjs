import test from 'node:test';
import assert from 'node:assert/strict';
import { routeAiTask } from '../src/providers/ai-task-router.mjs';

function entry(id,{local=true,quality=70,latency=30,ready=true}={}){
  return {provider:{id,name:id},status:{id,name:id,available:ready,authenticated:ready,ready,local,qualityTier:quality,contextWindow:200000,latencyMs:latency,capabilities:['advisory','controlled_fix','tool_calling','structured_output']}};
}
function settings(){return{routing:{strategy:'local_first',cloudFallbackEnabled:false,preferLocalForSensitiveCode:true,requireManualCloudEnable:true},providers:{ollama_local:{enabled:true,allowModes:['advisory','fix'],maxRisk:'high',maxEstimatedInputTokens:100000,priority:10},claude_code_cli:{enabled:false,allowModes:['advisory','fix'],maxRisk:'critical',maxEstimatedInputTokens:200000,priority:80}},customProviders:[]}}

test('automatically selects an enabled local provider for sensitive code',()=>{
  const decision=routeAiTask({task:{mode:'fix',risk:'high',domain:'checkout',sensitive:true},entries:[entry('ollama_local'),entry('claude_code_cli',{local:false,quality:98})],settings:settings()});
  assert.equal(decision.selectedProviderId,'ollama_local');
  assert.match(decision.rejected.find(x=>x.provider==='claude_code_cli').reason,/disabled/);
});

test('supports a manual override only when provider policy allows it',()=>{
  const s=settings();s.providers.claude_code_cli.enabled=true;s.routing.cloudFallbackEnabled=true;
  const decision=routeAiTask({task:{mode:'advisory',risk:'medium',domain:'strategy',sensitive:false},entries:[entry('ollama_local'),entry('claude_code_cli',{local:false,quality:98})],settings:s,preferred:'claude_code_cli'});
  assert.equal(decision.selectedProviderId,'claude_code_cli');
  assert.equal(decision.reason,'manual_override');
});

test('rejects manual selection of a disabled provider',()=>{
  assert.throws(()=>routeAiTask({task:{mode:'advisory'},entries:[entry('claude_code_cli',{local:false})],settings:settings(),preferred:'claude_code_cli'}),/disabled by user/);
});


test('enforces provider daily and monthly cost budgets before inference',()=>{
  const s=settings();
  s.providers.claude_code_cli.enabled=true;
  s.providers.claude_code_cli.dailyBudgetUsd=1;
  s.providers.claude_code_cli.monthlyBudgetUsd=10;
  s.routing.cloudFallbackEnabled=true;
  const decision=routeAiTask({
    task:{mode:'advisory',risk:'medium',domain:'strategy',sensitive:false},
    entries:[entry('ollama_local'),entry('claude_code_cli',{local:false,quality:99})],
    settings:s,
    usageSummary:{todayByProvider:{claude_code_cli:{costUsd:1.2}},monthByProvider:{claude_code_cli:{costUsd:4}}}
  });
  assert.equal(decision.selectedProviderId,'ollama_local');
  assert.match(decision.rejected.find(x=>x.provider==='claude_code_cli').reason,/daily budget exhausted/);
});

test('routes an oversized multi-file fix to Ollama with a bounded batch plan',()=>{
  const s=settings();
  s.providers.ollama_local.maxEstimatedInputTokens=65_536;
  s.providers.ollama_local.contextReserveRatio=0.28;
  const files=Array.from({length:91},(_,index)=>`pages/page-${index+1}.html`);
  const ollama=entry('ollama_local');
  ollama.status.contextWindow=32_768;
  const decision=routeAiTask({
    task:{mode:'fix',risk:'medium',domain:'seo',courtCase:{affectedFiles:files,risk:'medium',domain:'seo'}},
    entries:[ollama],
    settings:s
  });
  assert.equal(decision.selectedProviderId,'ollama_local');
  assert.equal(decision.executionPlan.mode,'batched_fix');
  assert.ok(decision.executionPlan.batchCount>1);
  assert.equal(decision.contextPlan.batches.flatMap(batch=>batch.files).length,91);
});
