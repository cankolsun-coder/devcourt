import { requestJson, normalizedStatus } from './http-client.mjs';
import { GoogleOAuthTokenSource } from './google-oauth.mjs';

export class SearchConsoleConnector {
  constructor({ siteUrl = process.env.DEVCOURT_GSC_SITE_URL, accessToken = process.env.DEVCOURT_GSC_ACCESS_TOKEN, clientId = process.env.DEVCOURT_GSC_CLIENT_ID, clientSecret = process.env.DEVCOURT_GSC_CLIENT_SECRET, refreshToken = process.env.DEVCOURT_GSC_REFRESH_TOKEN, fetchImpl = globalThis.fetch } = {}) {
    this.siteUrl = siteUrl || null;
    this.tokens = new GoogleOAuthTokenSource({ accessToken, clientId, clientSecret, refreshToken, fetchImpl });
    this.fetchImpl = fetchImpl;
  }

  status() {
    return normalizedStatus({ id: 'search_console', name: 'Google Search Console', configured: Boolean(this.siteUrl && this.tokens.configured()), host: 'searchconsole.googleapis.com', capabilities: ['search_analytics', 'sitemaps', 'sites', 'url_inspection'], auth: { type: this.tokens.accessToken ? 'access_token' : 'oauth_refresh_token', configured: this.tokens.configured() }, message: this.siteUrl && this.tokens.configured() ? 'Search Console API hazır.' : 'DEVCOURT_GSC_SITE_URL + access token veya OAuth refresh token gerekli.' });
  }

  async test() {
    const data = await this.#request('/sites');
    return { ok: true, connector: 'search_console', sites: data.data?.siteEntry ?? [] };
  }

  async querySearchAnalytics({ startDate, endDate, dimensions = ['date'], type = 'web', dimensionFilterGroups = [], rowLimit = 1000, startRow = 0, dataState = 'final' } = {}) {
    if (!startDate || !endDate) throw new Error('Search Console startDate and endDate are required.');
    return this.#request(`/sites/${encodeURIComponent(this.siteUrl)}/searchAnalytics/query`, { method: 'POST', body: { startDate, endDate, dimensions, type, dimensionFilterGroups, rowLimit, startRow, dataState } });
  }

  async listSitemaps() { return this.#request(`/sites/${encodeURIComponent(this.siteUrl)}/sitemaps`); }

  async inspectUrl({ inspectionUrl, languageCode = 'tr-TR' } = {}) {
    if (!inspectionUrl) throw new Error('inspectionUrl is required.');
    return this.#request('/urlInspection/index:inspect', { method: 'POST', body: { inspectionUrl, siteUrl: this.siteUrl, languageCode } });
  }

  async #request(path, { method = 'GET', body = undefined } = {}) {
    if (!this.siteUrl || !this.tokens.configured()) throw new Error('Search Console connector is not configured.');
    const accessToken = await this.tokens.getAccessToken();
    return requestJson(`https://www.googleapis.com/webmasters/v3${path}`, { method, headers: { authorization: `Bearer ${accessToken}` }, body, fetchImpl: this.fetchImpl, label: `Search Console ${path}` });
  }
}
