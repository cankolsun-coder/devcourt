import { createSign } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export const GITHUB_API_VERSION = '2026-03-10';

export function createGitHubAppJwt({ appId, privateKey, now = Date.now() }) {
  const issuer = String(appId ?? '').trim();
  if (!issuer) throw new TypeError('GitHub App ID is required');
  if (typeof privateKey !== 'string' || !privateKey.includes('PRIVATE KEY')) throw new TypeError('A PEM private key is required');
  const issuedAt = Math.floor(now / 1000) - 60;
  const payload = { iat: issuedAt, exp: issuedAt + 540, iss: issuer };
  const header = { alg: 'RS256', typ: 'JWT' };
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  return `${unsigned}.${signer.sign(privateKey).toString('base64url')}`;
}

export async function loadGitHubAppConfiguration(env = process.env) {
  const appId = env.DEVCOURT_GITHUB_APP_ID?.trim() || null;
  const slug = env.DEVCOURT_GITHUB_APP_SLUG?.trim() || null;
  const privateKeyPath = env.DEVCOURT_GITHUB_APP_PRIVATE_KEY_PATH?.trim() || null;
  const privateKeyInline = env.DEVCOURT_GITHUB_APP_PRIVATE_KEY?.replaceAll('\\n', '\n') || null;
  let privateKey = privateKeyInline;
  if (!privateKey && privateKeyPath) privateKey = await readFile(privateKeyPath, 'utf8');
  return {
    configured: Boolean(appId && privateKey),
    appId,
    slug,
    privateKey,
    installUrl: slug ? `https://github.com/apps/${encodeURIComponent(slug)}/installations/new` : null
  };
}

export async function createInstallationAccessToken({ appId, privateKey, installationId, fetchImpl = globalThis.fetch, apiBase = 'https://api.github.com' }) {
  if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl must be a function');
  const jwt = createGitHubAppJwt({ appId, privateKey });
  const response = await fetchImpl(`${apiBase}/app/installations/${encodeURIComponent(String(installationId))}/access_tokens`, {
    method: 'POST',
    headers: githubHeaders(jwt, 'DevCourt/0.3')
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || typeof payload.token !== 'string') throw new Error(payload.message || `GitHub installation token request failed (${response.status})`);
  return { token: payload.token, expiresAt: payload.expires_at ?? null, permissions: payload.permissions ?? {}, repositorySelection: payload.repository_selection ?? null };
}

export async function getInstallation({ appId, privateKey, installationId, fetchImpl = globalThis.fetch, apiBase = 'https://api.github.com' }) {
  const jwt = createGitHubAppJwt({ appId, privateKey });
  const response = await fetchImpl(`${apiBase}/app/installations/${encodeURIComponent(String(installationId))}`, {
    headers: githubHeaders(jwt, 'DevCourt/0.3')
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || `GitHub installation lookup failed (${response.status})`);
  return payload;
}

export async function listInstallationRepositories(options) {
  const access = await createInstallationAccessToken(options);
  const response = await options.fetchImpl?.('https://api.github.com/installation/repositories?per_page=100', {
    headers: githubHeaders(access.token, 'DevCourt/0.3')
  }) ?? await fetch('https://api.github.com/installation/repositories?per_page=100', { headers: githubHeaders(access.token, 'DevCourt/0.3') });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || `GitHub repository listing failed (${response.status})`);
  return {
    tokenExpiresAt: access.expiresAt,
    repositories: (payload.repositories ?? []).map((repo) => ({
      id: repo.id,
      fullName: repo.full_name,
      name: repo.name,
      private: repo.private === true,
      defaultBranch: repo.default_branch ?? 'main',
      permissions: repo.permissions ?? null,
      archived: repo.archived === true
    }))
  };
}

export function githubHeaders(token, userAgent = 'DevCourt/0.3') {
  return {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'x-github-api-version': GITHUB_API_VERSION,
    'user-agent': userAgent
  };
}

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}
