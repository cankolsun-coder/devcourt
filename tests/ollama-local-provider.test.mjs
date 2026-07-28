import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { OllamaLocalProvider } from '../src/providers/ollama-local-provider.mjs';

test('discovers a token-free Ollama model and produces structured advisory output', async (t) => {
  const mock = await startMockOllama();
  t.after(() => mock.server.close());
  const provider = new OllamaLocalProvider({ baseUrl: mock.baseUrl, model: 'qwen3-coder:30b', timeoutMs: 5_000 });
  const status = await provider.status();
  assert.equal(status.available, true);
  assert.equal(status.tokenRequired, false);
  assert.equal(status.model, 'qwen3-coder:30b');
  assert.equal(status.modelContextWindow, 40960);
  assert.equal(status.contextWindow, 32768);
  const response = await provider.advise({ cwd: process.cwd(), prompt: 'Audit', systemPrompt: 'System', maxTurns: 1 });
  assert.equal(response.provider, 'ollama_local');
  assert.equal(response.costUsd, 0);
  assert.equal(response.result.executiveSummary, 'Yerel danışmanlık tamamlandı.');
  assert.equal(response.usage.promptTokens, 12);
});

test('uses bounded repository tools to write code only inside the supplied workspace', async (t) => {
  const mock = await startMockOllama();
  t.after(() => mock.server.close());
  const root = await mkdtemp(path.join(tmpdir(), 'devcourt-ollama-fix-'));
  const provider = new OllamaLocalProvider({ baseUrl: mock.baseUrl, model: 'qwen3-coder:30b', timeoutMs: 5_000, maxToolTurns: 4 });
  const response = await provider.fix({ cwd: root, prompt: 'Create health file', systemPrompt: 'Safe agent', maxTurns: 3 });
  assert.equal(await readFile(path.join(root, 'health.txt'), 'utf8'), 'DEVCOURT_LOCAL_AI_OK\n');
  assert.equal(response.result.changedFiles[0], 'health.txt');
  assert.equal(response.result.toolAudit[0].name, 'write_file');
  assert.equal(response.result.toolAudit[0].ok, true);
});

async function startMockOllama() {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    response.setHeader('content-type', 'application/json');
    if (url.pathname === '/api/version') return response.end(JSON.stringify({ version: '0.test' }));
    if (url.pathname === '/api/show') return response.end(JSON.stringify({ model_info: { 'qwen3.context_length': 40960 } }));
    if (url.pathname === '/api/tags') return response.end(JSON.stringify({ models: [{ name: 'qwen3-coder:30b', model: 'qwen3-coder:30b', size: 19_000_000_000, details: { parameter_size: '30.5B', quantization_level: 'Q4_K_M' } }] }));
    if (url.pathname !== '/api/chat') { response.statusCode = 404; return response.end('{}'); }
    const body = await readBody(request);
    if (body.format?.properties?.executiveSummary) {
      return response.end(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify({ executiveSummary: 'Yerel danışmanlık tamamlandı.', recommendations: [], roadmap: [], assumptions: [] }) }, prompt_eval_count: 12, eval_count: 7 }));
    }
    if (body.format?.properties?.changedFiles) {
      return response.end(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify({ summary: 'Yerel dosya oluşturuldu.', changedFiles: ['health.txt'], testsRecommended: [], risks: [], assumptions: [], completionClaim: 'Değişiklik hazır.' }) }, prompt_eval_count: 20, eval_count: 10 }));
    }
    const alreadyUsedTool = body.messages?.some((message) => message.role === 'tool');
    if (!alreadyUsedTool) {
      return response.end(JSON.stringify({ message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'write_file', arguments: { path: 'health.txt', content: 'DEVCOURT_LOCAL_AI_OK\n', overwrite: false } } }] } }));
    }
    return response.end(JSON.stringify({ message: { role: 'assistant', content: 'Implementation complete.' } }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function readBody(request) {
  let text = '';
  for await (const chunk of request) text += chunk;
  return JSON.parse(text || '{}');
}
