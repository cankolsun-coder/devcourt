import { requestJson } from './http-client.mjs';

export class GoogleOAuthTokenSource {
  constructor({ accessToken = null, clientId = null, clientSecret = null, refreshToken = null, fetchImpl = globalThis.fetch } = {}) {
    this.accessToken = accessToken || null;
    this.clientId = clientId || null;
    this.clientSecret = clientSecret || null;
    this.refreshToken = refreshToken || null;
    this.fetchImpl = fetchImpl;
    this.cached = null;
  }

  configured() {
    return Boolean(this.accessToken || (this.clientId && this.clientSecret && this.refreshToken));
  }

  async getAccessToken() {
    if (this.accessToken) return this.accessToken;
    if (this.cached && this.cached.expiresAt > Date.now() + 60_000) return this.cached.accessToken;
    if (!this.clientId || !this.clientSecret || !this.refreshToken) throw new Error('Google OAuth credentials are incomplete.');
    const response = await requestJson('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
      body: undefined,
      fetchImpl: async (url, options) => {
        const params = new URLSearchParams({ grant_type: 'refresh_token', client_id: this.clientId, client_secret: this.clientSecret, refresh_token: this.refreshToken });
        return this.fetchImpl(url, { ...options, body: params.toString(), headers: { ...options.headers, 'content-type': 'application/x-www-form-urlencoded' } });
      },
      label: 'Google OAuth token refresh'
    });
    const expiresIn = Number(response.data?.expires_in ?? 3600);
    this.cached = { accessToken: response.data?.access_token, expiresAt: Date.now() + expiresIn * 1000 };
    if (!this.cached.accessToken) throw new Error('Google OAuth did not return an access token.');
    return this.cached.accessToken;
  }
}
