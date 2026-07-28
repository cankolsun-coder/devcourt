import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ProviderSettingsStore, publicProviderSettings } from '../src/providers/provider-settings-store.mjs';

test('keeps cloud providers disabled by default and persists manual provider policy', async () => {
  const dir=await mkdtemp(path.join(tmpdir(),'devcourt-provider-settings-'));
  const file=path.join(dir,'providers.json');
  const store=new ProviderSettingsStore(file);
  const initial=await store.read();
  assert.equal(initial.providers.claude_code_cli.enabled,false);
  assert.equal(initial.providers.ollama_local.enabled,true);
  await store.updateProvider('claude_code_cli',{enabled:true,allowModes:['advisory'],monthlyBudgetUsd:12.5,maxRisk:'high'});
  const updated=await store.read();
  assert.equal(updated.providers.claude_code_cli.enabled,true);
  assert.deepEqual(updated.providers.claude_code_cli.allowModes,['advisory']);
  assert.equal(updated.providers.claude_code_cli.monthlyBudgetUsd,12.5);
  const raw=await readFile(file,'utf8');
  assert.doesNotMatch(raw,/sk-ant|api[_-]?key\s*:/i);
});

test('adds a token-reference-only OpenAI-compatible local provider', async () => {
  const dir=await mkdtemp(path.join(tmpdir(),'devcourt-provider-custom-'));
  const store=new ProviderSettingsStore(path.join(dir,'providers.json'));
  const provider=await store.addCustomProvider({id:'custom-lab',name:'Lab Local',baseUrl:'http://127.0.0.1:9999/v1',apiKeyEnv:'DEVCOURT_LAB_KEY',allowModes:['advisory','fix']});
  assert.equal(provider.local,true);
  const settings=publicProviderSettings(await store.read());
  assert.equal(settings.customProviders[0].apiKeyEnv,'DEVCOURT_LAB_KEY');
  assert.equal(settings.customProviders[0].apiKeyConfigured,false);
});
