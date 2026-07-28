import test from 'node:test';
import assert from 'node:assert/strict';
import { deterministicAdvisory, runProjectAdvisory } from '../src/advisory-engine.mjs';

test('produces a deterministic advisory when no AI provider is configured',async()=>{
  const run={id:'AUD-1',verdict:{statement:'Düzeltme gerekli'},opportunities:[{id:'OPP-1',title:'SEO temeli',domain:'seo',classification:'evidence_backed',rationale:'Sitemap eksik',impact:5,effort:2,confidence:90,risk:'medium',evidence:[{code:'SITEMAP_MISSING'}],nextAction:'Sitemap ekle',successMetrics:['Indexed pages'],priority:'P1',priorityScore:90,kind:'foundation'}],report:{findings:[]}};
  const result=deterministicAdvisory(run);
  assert.equal(result.recommendations.length,1);
  const advisory=await runProjectAdvisory({project:{id:'P1',name:'Shop'},rootPath:'.',run,skillPacks:[],provider:null});
  assert.equal(advisory.provider,'deterministic_core');
  assert.equal(advisory.status,'completed');
});
