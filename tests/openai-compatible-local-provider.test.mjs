import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { OpenAiCompatibleLocalProvider } from '../src/providers/openai-compatible-local-provider.mjs';

test('discovers and uses an OpenAI-compatible token-free local endpoint',async(t)=>{
  const server=createServer(async(req,res)=>{
    res.setHeader('content-type','application/json');
    if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'qwen-local'}]}));
    if(req.url==='/v1/chat/completions'){
      let body='';for await(const chunk of req)body+=chunk;
      const parsed=JSON.parse(body||'{}');
      const testPrompt=parsed.messages?.some(m=>String(m.content).includes('DEVCOURT_LOCAL_PROVIDER_OK'));
      const content=testPrompt?'DEVCOURT_LOCAL_PROVIDER_OK':JSON.stringify({executiveSummary:'Yerel analiz',recommendations:[],roadmap:[],assumptions:[]});
      return res.end(JSON.stringify({id:'chat-1',choices:[{message:{role:'assistant',content}}],usage:{prompt_tokens:11,completion_tokens:7,total_tokens:18}}));
    }
    res.statusCode=404;res.end('{}');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
  const {port}=server.address();
  const provider=new OpenAiCompatibleLocalProvider({id:'custom-test',name:'Test Local',baseUrl:`http://127.0.0.1:${port}/v1`});
  const status=await provider.status();assert.equal(status.ready,true);assert.equal(status.model,'qwen-local');
  const check=await provider.testModel();assert.equal(check.ok,true);assert.equal(check.usage.totalTokens,18);
  const result=await provider.advise({cwd:'.',prompt:'Analiz',systemPrompt:'Sistem'});assert.equal(result.costUsd,0);assert.equal(result.result.executiveSummary,'Yerel analiz');
});
