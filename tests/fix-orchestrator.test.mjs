import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createControlledFixProposal } from '../src/fix-orchestrator.mjs';

const policy={id:'test',protectedPaths:[],deniedPaths:['.env'],allowedCommands:[],deniedCommandFragments:[],maxFilesByRisk:{low:8,medium:6,high:4,critical:2},humanApprovalRisks:['high','critical'],requiredEvidenceByRisk:{},requiredProsecutorsByRisk:{},deterministicGates:{}};

test('lets a Claude-compatible provider edit only an isolated workspace',async()=>{
  const source=await mkdtemp(path.join(tmpdir(),'devcourt-fix-source-'));
  const workspaces=await mkdtemp(path.join(tmpdir(),'devcourt-fix-workspaces-'));
  await writeFile(path.join(source,'index.html'),'<a href="#">Broken</a>');
  const provider={id:'mock_claude',async fix({cwd}){await writeFile(path.join(cwd,'index.html'),'<a href="/products.html">Products</a>');return{model:'mock',durationMs:1,costUsd:0,turns:1,sessionId:null,result:{summary:'Link fixed',changedFiles:['index.html'],testsRecommended:[],risks:[],assumptions:[],completionClaim:'Changed'}};}};
  const proposal=await createControlledFixProposal({project:{id:'P1',name:'Shop'},sourceRoot:source,courtCase:{id:'C1',sourceRunId:'A1',risk:'medium',domain:'design',title:'Fix link',affectedFiles:['index.html'],acceptanceCriteria:[],requiredEvidence:[]},skillPacks:[],policy,workspacesRoot:workspaces,provider,keepWorkspace:true});
  assert.equal(proposal.status,'evidence_ready');
  assert.deepEqual(proposal.changes.files,['index.html']);
  assert.equal(await readFile(path.join(source,'index.html'),'utf8'),'<a href="#">Broken</a>');
  assert.match(await readFile(path.join(proposal.workspace.rootPath,'index.html'),'utf8'),/products/);
});
