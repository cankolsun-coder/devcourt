import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { createIsolatedWorkspace, detectVerificationCommands, runVerificationCommands } from './workspace-sandbox.mjs';
import { evaluateChangeRequest } from './policy-engine.mjs';
import { routeAiProvider } from './providers/ai-provider-registry.mjs';

export async function createControlledFixProposal({ project, sourceRoot, courtCase, skillPacks, policy, workspacesRoot, providerPreference='auto', provider:suppliedProvider=undefined, providerSettings=null, usageSummary=null, usageStore=null, jobId=null, onProgress=null, onEvent=null, store=null, ledger=null, keepWorkspace=true, routingDecision: suppliedRoutingDecision=null }) {
  if (!courtCase) throw new Error('Court case is required');
  if (!sourceRoot) throw new Error('A materialized repository is required');
  const id=`FIX-${randomUUID()}`; const startedAt=new Date().toISOString();
  await onProgress?.('provider_routing','Vakanın risk ve karmaşıklığına göre AI sağlayıcısı seçiliyor.',18);
  const routingDecision=suppliedProvider===undefined?await routeAiProvider(providerPreference,{mode:'fix',task:{courtCase,risk:courtCase.risk,domain:courtCase.domain,estimatedInputTokens:estimateFixTokens(courtCase),sensitive:courtCase.protectedDomain===true},settings:providerSettings,usageSummary}):(suppliedRoutingDecision ?? null);
  const provider=suppliedProvider===undefined?routingDecision.provider:suppliedProvider;
  if(!provider) throw new Error('Bu görev için etkin ve politika tarafından izin verilen bir AI sağlayıcısı bulunamadı. Provider Manager ayarlarını kontrol edin.');
  if(ledger) await ledger.append({type:'fix.started',actor:provider.id,caseId:id,payload:{projectId:project.id,courtCaseId:courtCase.id,risk:courtCase.risk}});
  await onProgress?.('workspace_snapshot','Kaynak branch salt okunur snapshot olarak izole workspace’e kopyalanıyor.',28);
  const workspace=await createIsolatedWorkspace({sourceRoot,workspacesRoot,caseId:courtCase.id,keep:keepWorkspace});
  let response=null;
  try{
    const skills=selectSkills(skillPacks,courtCase);
    await onProgress?.('skills_loaded',`${skills.length} uzman skill paketi göreve yüklendi.`,36,{skills:skills.map((item)=>item.id)});
    const contextPlan = routingDecision?.contextPlan ?? { mode: 'single', batchCount: 1, batches: [] };
    const batches = contextPlan.mode === 'batched_fix' && contextPlan.batches?.length
      ? contextPlan.batches
      : [{ index: 1, files: courtCase.affectedFiles ?? [], estimatedTokens: routingDecision?.profile?.estimatedInputTokens ?? 0 }];
    const responses = [];
    for (const batch of batches) {
      const batchCase = { ...courtCase, affectedFiles: batch.files, batch: { index: batch.index, total: batches.length } };
      const startProgress = 40 + Math.floor(((batch.index - 1) / batches.length) * 25);
      await onProgress?.('ai_inference',`${provider.name??provider.id} batch ${batch.index}/${batches.length} üzerinde kontrollü kod üretimine başladı.`,startProgress,{ batch: batch.index, totalBatches: batches.length, files: batch.files.length, contextMode: contextPlan.mode });
      const batchResponse = await provider.fix({
        cwd:workspace.rootPath,
        prompt:buildFixPrompt(project,batchCase,skills),
        systemPrompt:buildFixSystemPrompt(batchCase,skills),
        maxTurns:Math.min(20,8+skills.length),
        effort:'high',
        onEvent: async (event) => onEvent?.({ ...event, batch: batch.index, totalBatches: batches.length })
      });
      responses.push(batchResponse);
      if(usageStore)await usageStore.record({projectId:project.id,caseId:courtCase.id,jobId,mode:'fix',provider:provider.id,model:batchResponse.model,status:'completed',selectedReason:routingDecision?.reasons?.join(' · ')??null,fallbackChain:routingDecision?.candidates?.map((item)=>item.provider)??[],durationMs:batchResponse.durationMs,costUsd:batchResponse.costUsd,usage:batchResponse.usage,local:provider.id.includes('local'),subscriptionMetered:provider.id==='claude_code_cli',metadata:{batch:batch.index,totalBatches:batches.length,taskProfile:routingDecision?.profile ?? null},taskProfile:routingDecision?.profile ?? null});
    }
    response=mergeProviderResponses(responses,contextPlan);
    await onProgress?.('diff_analysis','Agent değişiklikleri hesaplanıyor ve hassas dosyalar kontrol ediliyor.',67);
    const changes=await workspace.changes();
    const diff=await workspace.diff();
    const verificationCommands=await detectVerificationCommands(workspace.rootPath);
    await onProgress?.('policy_gate','Değişiklik kapsamı policy engine tarafından değerlendiriliyor.',75,{files:changes.files});
    const scope=evaluateChangeRequest(policy,{risk:courtCase.risk,files:changes.files,commands:verificationCommands});
    await onProgress?.('verification','İzin verilen doğrulama komutları izole workspace’te çalıştırılıyor.',84,{commands:verificationCommands});
    const verification=scope.accepted?await runVerificationCommands(workspace.rootPath,verificationCommands):[];
    const testsPassed=verification.every((item)=>item.success);
    const status=!scope.accepted?'blocked_by_policy':!changes.files.length?'no_change':testsPassed?'evidence_ready':'verification_failed';
    const proposal={
      id,projectId:project.id,projectName:project.name,courtCaseId:courtCase.id,sourceRunId:courtCase.sourceRunId,
      sourceBranch:courtCase.branch||project.ref||'working-tree',baseBranch:project.targetBranch||courtCase.branch||project.ref||null,
      proposedAgentBranch:buildAgentBranchName(courtCase),sourceCommitSha:courtCase.commitSha||null,
      provider:provider.id,providerMetadata:{model:response.model,durationMs:response.durationMs,costUsd:response.costUsd,turns:response.turns,sessionId:response.sessionId,usage:response.usage??null,batches:response.batches??1},routingDecision:routingDecision?publicRoutingDecision(routingDecision):null,
      status,startedAt,completedAt:new Date().toISOString(),workspace:{id:workspace.id,rootPath:workspace.rootPath,retained:keepWorkspace},
      changes:{...changes, files: diff.files.map((item)=>item.path)},
      diff,
      scope,verificationCommands,verification,agentReport:response.result,
      executionTrace:{
        selectedSkills:skills.map((item)=>({id:item.id,name:item.displayName,version:item.version})),
        provider:provider.id,
        model:response.model,
        batches:response.batches ?? 1,
        toolCalls:(response.result?.batchReports ?? []).flatMap((item)=>item.toolAudit ?? []),
        generatedAt:new Date().toISOString()
      },
      humanApprovalRequired:true,mergeAllowed:false,directProductionAction:false,
      statement:statement(status,changes,verification)
    };
    await onProgress?.('court_review','Test, risk ve kapsam kanıtları mahkeme kararına hazırlanıyor.',94,{status});
    if(store)await store.save(proposal);
    if(ledger)await ledger.append({type:'fix.completed',actor:provider.id,caseId:id,payload:{status,changedFiles:changes.files,scopeAccepted:scope.accepted,testsPassed}});
    return proposal;
  }catch(error){
    const failed={id,projectId:project.id,projectName:project.name,courtCaseId:courtCase.id,sourceBranch:courtCase.branch||project.ref||'working-tree',baseBranch:project.targetBranch||courtCase.branch||project.ref||null,proposedAgentBranch:buildAgentBranchName(courtCase),provider:provider.id,status:'failed',startedAt,completedAt:new Date().toISOString(),workspace:{id:workspace.id,rootPath:workspace.rootPath,retained:keepWorkspace},error:error.message,humanApprovalRequired:true,mergeAllowed:false};
    if(store)await store.save(failed); if(ledger)await ledger.append({type:'fix.failed',actor:provider.id,caseId:id,payload:{error:error.message}}); throw Object.assign(error,{proposal:failed});
  }finally{if(!keepWorkspace)await workspace.cleanup();}
}

function selectSkills(packs,courtCase){
  const domain=courtCase.domain; const preferred={commerce:['commerce-architect','test-regression'],seo:['technical-seo'],crm:['crm-lifecycle','analytics-measurement'],design:['design-system','accessibility'],accessibility:['accessibility'],security:['application-security'],testing:['test-regression'],performance:['performance'],debugging:['debugging-reliability'],operations:['devops-release']}[domain]??[];
  return (packs??[]).filter((item)=>item.enabled&&item.modes.includes('fix')&&(preferred.includes(item.id)||item.domains.includes(domain))).slice(0,4);
}
function buildFixSystemPrompt(courtCase,skills){
  return `You are DevCourt's controlled implementation agent operating inside a disposable copy of a repository.\n\nHard rules:\n- Work only on case ${courtCase.id}.\n- Do not access network, secrets, production, GitHub, cloud services, customer data or parent directories.\n- Do not run shell commands. DevCourt runs deterministic verification after you finish.\n- Make the smallest coherent change that satisfies acceptance criteria.\n- Do not claim tests passed; report only files changed and tests DevCourt should run.\n- Never weaken validation, authentication, authorization, RLS, security headers or tests to make the task pass.\n- Preserve existing architecture and style unless the case requires a documented refactor.\n- Write code and report in Turkish where prose is needed.\n\nSelected skill packs:\n${skills.map((skill)=>`\n## ${skill.displayName}\n${skill.instructions.slice(0,7000)}`).join('\n')}`;
}
function buildFixPrompt(project,courtCase,skills){
  return `Implement a controlled fix proposal in the current sandbox repository. Return the required JSON report after editing files.\n\nProject: ${JSON.stringify({id:project.id,name:project.name,vertical:project.vertical},null,2)}\nCase: ${JSON.stringify({id:courtCase.id,priority:courtCase.priority,risk:courtCase.risk,domain:courtCase.domain,title:courtCase.title,findingCode:courtCase.findingCode,affectedFiles:courtCase.affectedFiles,acceptanceCriteria:courtCase.acceptanceCriteria,requiredEvidence:courtCase.requiredEvidence,protectedDomain:courtCase.protectedDomain},null,2)}\nSkills: ${skills.map((item)=>item.id).join(', ')}\n${courtCase.batch?`Batch: ${courtCase.batch.index}/${courtCase.batch.total}. Modify only the affected files listed in this batch.\n`:''}\nFirst inspect the relevant code. Then apply only the minimal implementation and tests possible without external access. If the task cannot be safely completed, make no change and explain the blocker in the JSON report.`;
}
function buildAgentBranchName(courtCase) {
  const raw = `${courtCase.priority || 'task'}-${courtCase.findingCode || courtCase.title || courtCase.id}`.toLowerCase();
  const slug = raw.normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 54) || 'controlled-fix';
  return `devcourt/${slug}`;
}

function statement(status,changes,verification){
  if(status==='blocked_by_policy')return 'Değişiklik kapsamı DevCourt politikası tarafından engellendi.';
  if(status==='no_change')return 'Agent güvenli ve doğrulanabilir bir değişiklik üretemedi.';
  if(status==='verification_failed')return `Değişiklik üretildi ancak ${verification.filter((item)=>!item.success).length} doğrulama komutu başarısız oldu.`;
  return `${changes.files.length} dosyalık değişiklik önerisi üretildi; otomatik doğrulamalar geçti ve insan incelemesi gerekiyor.`;
}

function estimateFixTokens(courtCase){return 6_000+(courtCase.affectedFiles?.length??0)*900+String(courtCase.acceptanceCriteria??'').length/3;}
function mergeProviderResponses(responses,contextPlan){
  const list=responses.filter(Boolean);
  const usage=list.reduce((acc,item)=>({promptTokens:acc.promptTokens+Number(item.usage?.promptTokens??0),completionTokens:acc.completionTokens+Number(item.usage?.completionTokens??0),totalTokens:acc.totalTokens+Number(item.usage?.totalTokens??0)}),{promptTokens:0,completionTokens:0,totalTokens:0});
  const changedFiles=[...new Set(list.flatMap((item)=>item.result?.changedFiles??[]))];
  const testsToRun=[...new Set(list.flatMap((item)=>item.result?.testsToRun??[]))];
  const risks=[...new Set(list.flatMap((item)=>item.result?.risks??[]))];
  const notes=list.map((item,index)=>item.result?.summary?`Batch ${index+1}: ${item.result.summary}`:null).filter(Boolean);
  return {
    model:list[0]?.model??null, durationMs:list.reduce((sum,item)=>sum+Number(item.durationMs??0),0), costUsd:list.reduce((sum,item)=>sum+Number(item.costUsd??0),0), turns:list.reduce((sum,item)=>sum+Number(item.turns??0),0), sessionId:list.map((item)=>item.sessionId).filter(Boolean).join(',' )||null, usage, batches:list.length, contextPlan,
    result:{ summary:notes.join(' '), changedFiles, testsToRun, risks, blocked:list.some((item)=>item.result?.blocked===true), batchReports:list.map((item,index)=>({batch:index+1,...item.result})) }
  };
}
function publicRoutingDecision(value){return value?{selectedProviderId:value.selectedProviderId,selectedModel:value.selectedModel,score:value.score,reason:value.reason,reasons:value.reasons,profile:value.profile,candidates:value.candidates,rejected:value.rejected,executionPlan:value.executionPlan}:null;}
