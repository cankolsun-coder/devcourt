import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyGitHubWebhookSignature } from '../src/github-webhook.mjs';

test('verifies GitHub webhook HMAC signatures', () => {
  const payload = Buffer.from('{"action":"opened"}');
  const secret = 'test-secret';
  const signature = `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`;
  assert.equal(verifyGitHubWebhookSignature({ secret, payload, signature }), true);
  assert.equal(verifyGitHubWebhookSignature({ secret, payload: Buffer.from('changed'), signature }), false);
});
