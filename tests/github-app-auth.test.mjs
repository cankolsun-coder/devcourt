import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { createGitHubAppJwt, createInstallationAccessToken } from '../src/github-app-auth.mjs';

test('creates an RS256 GitHub App JWT with the expected issuer', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const jwt = createGitHubAppJwt({ appId: '12345', privateKey, now: 1_800_000_000_000 });
  const [header, payload, signature] = jwt.split('.');
  assert.equal(JSON.parse(Buffer.from(payload, 'base64url')).iss, '12345');
  const verifier = createVerify('RSA-SHA256');
  verifier.update(`${header}.${payload}`);
  verifier.end();
  assert.equal(verifier.verify(publicKey, Buffer.from(signature, 'base64url')), true);
});

test('requests a short-lived installation access token', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  let authorization = '';
  const fetchImpl = async (_url, options) => {
    authorization = options.headers.authorization;
    return new Response(JSON.stringify({ token: 'ghs_example', expires_at: '2030-01-01T00:00:00Z', permissions: { contents: 'read' } }), { status: 201 });
  };
  const result = await createInstallationAccessToken({ appId: '1', privateKey, installationId: '9', fetchImpl, apiBase: 'https://example.test' });
  assert.match(authorization, /^Bearer /);
  assert.equal(result.token, 'ghs_example');
});
