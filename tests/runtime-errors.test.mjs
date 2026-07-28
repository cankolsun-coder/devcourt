import test from 'node:test';
import assert from 'node:assert/strict';

import {
  RuntimeError,
  RuntimeErrorCode,
  normalizeRuntimeError
} from '../src/agent-runtime/runtime-errors.mjs';

test('serializes stable runtime error metadata', () => {
  const error = new RuntimeError({
    code: RuntimeErrorCode.MODEL_NOT_FOUND,
    stage: 'provider_preflight',
    message: 'Configured model was not found.',
    details: {
      configuredModel: 'qwen3:8b'
    }
  });

  assert.deepEqual(error.toJSON(), {
    name: 'RuntimeError',
    code: 'MODEL_NOT_FOUND',
    stage: 'provider_preflight',
    message: 'Configured model was not found.',
    retryable: true,
    details: {
      configuredModel: 'qwen3:8b'
    },
    suggestedAction: 'Modeli indirin veya kurulu modellerden birini seçin.'
  });
});

test('redacts prompts, credentials and bearer tokens from persisted errors', () => {
  const error = new RuntimeError({
    code: RuntimeErrorCode.MODEL_INFERENCE_FAILED,
    stage: 'provider_inference',
    message: 'Request failed with Bearer secret-value',
    details: {
      prompt: 'private source code',
      apiKey: 'sk-secret-value',
      authorization: 'Bearer abcdefghijklmnop',
      tokens: 321,
      nested: {
        accessToken: 'github_pat_secret',
        model: 'qwen3:8b'
      }
    }
  });

  const serialized = error.toJSON();

  assert.equal(serialized.details.prompt, '[REDACTED]');
  assert.equal(serialized.details.apiKey, '[REDACTED]');
  assert.equal(serialized.details.authorization, '[REDACTED]');
  assert.equal(serialized.details.tokens, 321);
  assert.equal(serialized.details.nested.accessToken, '[REDACTED]');
  assert.equal(serialized.details.nested.model, 'qwen3:8b');
  assert.doesNotMatch(serialized.message, /secret-value/);
});

test('normalizes network errors into actionable runtime errors', () => {
  const source = Object.assign(
    new Error('connect ECONNREFUSED 127.0.0.1:11434'),
    { code: 'ECONNREFUSED' }
  );

  const normalized = normalizeRuntimeError(source, {
    stage: 'provider_preflight'
  });

  assert.equal(normalized.code, RuntimeErrorCode.PROVIDER_UNREACHABLE);
  assert.equal(normalized.stage, 'provider_preflight');
  assert.equal(normalized.retryable, true);
});
