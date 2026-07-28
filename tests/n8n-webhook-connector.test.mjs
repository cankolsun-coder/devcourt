import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { N8nWebhookConnector, verifyN8nDevCourtSignature } from '../src/integrations/n8n-webhook-connector.mjs';

test('sends a signed, redacted DevCourt event to n8n', async (t) => {
  let received = null;
  const server = createServer(async (request, response) => {
    let rawBody = '';
    for await (const chunk of request) rawBody += chunk;
    received = { headers: request.headers, rawBody, body: JSON.parse(rawBody) };
    response.end(JSON.stringify({ accepted: true }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const port = server.address().port;
  const connector = new N8nWebhookConnector({ webhookUrl: `http://127.0.0.1:${port}/webhook/devcourt`, secret: 'test-secret', timeoutMs: 3_000 });
  const result = await connector.send('audit.completed', { projectId: 'P1', apiKey: 'must-not-leak', nested: { token: 'must-not-leak' } });
  assert.equal(result.ok, true);
  assert.equal(received.body.event, 'audit.completed');
  assert.equal(received.body.payload.apiKey, '[redacted]');
  assert.equal(received.body.payload.nested.token, '[redacted]');
  assert.equal(verifyN8nDevCourtSignature({ secret: 'test-secret', timestamp: received.headers['x-devcourt-timestamp'], rawBody: received.rawBody, signature: received.headers['x-devcourt-signature-256'] }), true);
});
