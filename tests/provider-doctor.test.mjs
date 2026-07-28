import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ProviderDoctor,
  normalizeLoopbackUrl
} from '../src/providers/provider-doctor.mjs';

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return payload;
    }
  };
}

test('diagnoses a healthy Ollama model with a minimal inference test', async () => {
  const calls = [];

  const doctor = new ProviderDoctor({
    fetchImpl: async (url, options = {}) => {
      calls.push({ url, options });

      if (url.endsWith('/api/tags')) {
        return jsonResponse({
          models: [
            {
              name: 'qwen3:8b',
              details: {
                family: 'qwen3',
                parameter_size: '8B'
              }
            }
          ]
        });
      }

      if (url.endsWith('/api/generate')) {
        return jsonResponse({
          model: 'qwen3:8b',
          response: 'OK',
          done: true
        });
      }

      return jsonResponse({}, 404);
    }
  });

  const result = await doctor.diagnoseOllama({
    configuredModel: 'qwen3:8b',
    contextWindow: 32_768
  });

  assert.equal(result.status, 'healthy');
  assert.equal(result.modelReady, true);
  assert.equal(result.inferenceReady, true);
  assert.equal(result.context.configuredWindow, 32_768);
  assert.deepEqual(result.availableModels, ['qwen3:8b']);
  assert.equal(calls.length, 2);

  const requestBody = JSON.parse(calls[1].options.body);
  assert.equal(requestBody.model, 'qwen3:8b');
  assert.equal(requestBody.stream, false);
});

test('reports an unavailable Ollama endpoint with an actionable error', async () => {
  const doctor = new ProviderDoctor({
    fetchImpl: async () => {
      throw Object.assign(
        new Error('connect ECONNREFUSED'),
        { code: 'ECONNREFUSED' }
      );
    }
  });

  const result = await doctor.diagnoseOllama({
    configuredModel: 'qwen3:8b'
  });

  assert.equal(result.status, 'unavailable');
  assert.equal(result.modelReady, false);
  assert.equal(result.error.code, 'PROVIDER_UNREACHABLE');
  assert.equal(result.error.stage, 'provider_preflight');
  assert.equal(result.error.retryable, true);
  assert.ok(result.error.suggestedAction);
});

test('reports a configured model that is not installed', async () => {
  let calls = 0;

  const doctor = new ProviderDoctor({
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({
        models: [{ name: 'llama3.2:3b' }]
      });
    }
  });

  const result = await doctor.diagnoseOllama({
    configuredModel: 'qwen3:8b'
  });

  assert.equal(result.status, 'unavailable');
  assert.equal(result.modelReady, false);
  assert.equal(result.inferenceReady, false);
  assert.equal(result.error.code, 'MODEL_NOT_FOUND');
  assert.deepEqual(result.availableModels, ['llama3.2:3b']);
  assert.equal(calls, 1, 'model yoksa inference başlatılmamalı');
});

test('reports provider request timeout without hanging the runtime', async () => {
  const doctor = new ProviderDoctor({
    timeoutMs: 10,
    fetchImpl: async (_url, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        }, { once: true });
      })
  });

  const result = await doctor.diagnoseOllama({
    configuredModel: 'qwen3:8b'
  });

  assert.equal(result.status, 'unavailable');
  assert.equal(result.error.code, 'PROVIDER_TIMEOUT');
  assert.equal(result.error.retryable, true);
});

test('rejects non-loopback Ollama endpoints', () => {
  assert.equal(
    normalizeLoopbackUrl('http://localhost:11434/'),
    'http://localhost:11434'
  );

  assert.throws(
    () => normalizeLoopbackUrl('https://example.com'),
    /only accepts loopback/
  );
});
