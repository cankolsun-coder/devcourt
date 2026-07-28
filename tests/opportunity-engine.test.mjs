import test from 'node:test';
import assert from 'node:assert/strict';
import { createOpportunityPortfolio, summarizeOpportunityPortfolio } from '../src/opportunity-engine.mjs';

test('creates evidence-backed and proactive cross-functional opportunities',()=>{
  const report={project:{name:'COSMOSKIN'},findings:[
    {id:'F1',code:'SITEMAP_MISSING',domain:'seo',severity:'high',message:'Sitemap missing',file:null,status:'open'},
    {id:'F2',code:'REQUIRED_CAPABILITY_NOT_DETECTED',domain:'crm',severity:'high',message:'CRM missing',file:null,status:'open'}
  ]};
  const items=createOpportunityPortfolio(report,{projectName:'COSMOSKIN',enabledSkillIds:['technical-seo','crm-lifecycle','growth-marketing']});
  assert.ok(items.some(x=>x.domain==='seo'&&x.classification==='evidence_backed'));
  assert.ok(items.some(x=>x.domain==='advertising'&&x.classification==='proactive_opportunity'));
  const summary=summarizeOpportunityPortfolio(items);
  assert.equal(summary.total,items.length);
  assert.ok(summary.proactive>0);
});
