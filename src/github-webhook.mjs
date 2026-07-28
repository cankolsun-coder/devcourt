import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyGitHubWebhookSignature({ secret, payload, signature }) {
  if (typeof secret !== 'string' || !secret) return false;
  if (!Buffer.isBuffer(payload)) payload = Buffer.from(payload ?? '');
  if (typeof signature !== 'string' || !signature.startsWith('sha256=')) return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`);
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}
