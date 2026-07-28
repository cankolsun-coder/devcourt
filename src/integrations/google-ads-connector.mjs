import { requestJson, normalizedStatus } from './http-client.mjs';
import { GoogleOAuthTokenSource } from './google-oauth.mjs';

export class GoogleAdsConnector {
  constructor({ developerToken = process.env.DEVCOURT_GOOGLE_ADS_DEVELOPER_TOKEN, customerId = process.env.DEVCOURT_GOOGLE_ADS_CUSTOMER_ID, loginCustomerId = process.env.DEVCOURT_GOOGLE_ADS_LOGIN_CUSTOMER_ID, accessToken = process.env.DEVCOURT_GOOGLE_ADS_ACCESS_TOKEN, clientId = process.env.DEVCOURT_GOOGLE_ADS_CLIENT_ID, clientSecret = process.env.DEVCOURT_GOOGLE_ADS_CLIENT_SECRET, refreshToken = process.env.DEVCOURT_GOOGLE_ADS_REFRESH_TOKEN, apiVersion = process.env.DEVCOURT_GOOGLE_ADS_API_VERSION || '25', fetchImpl = globalThis.fetch } = {}) {
    this.developerToken = developerToken || null;
    this.customerId = normalizeCustomerId(customerId);
    this.loginCustomerId = normalizeCustomerId(loginCustomerId);
    this.apiVersion = apiVersion;
    this.tokens = new GoogleOAuthTokenSource({ accessToken, clientId, clientSecret, refreshToken, fetchImpl });
    this.fetchImpl = fetchImpl;
  }

  status() {
    return normalizedStatus({ id: 'google_ads', name: 'Google Ads', configured: Boolean(this.developerToken && this.customerId && this.tokens.configured()), host: 'googleads.googleapis.com', capabilities: ['gaql_reporting', 'campaigns', 'ad_groups', 'keywords', 'customers'], auth: { type: 'oauth2_plus_developer_token', configured: Boolean(this.developerToken && this.tokens.configured()) }, message: this.developerToken && this.customerId && this.tokens.configured() ? `Google Ads API v${this.apiVersion} hazır.` : 'Developer token + customer ID + OAuth erişimi gerekli.' });
  }

  async test() {
    const accessToken = await this.tokens.getAccessToken();
    const response = await requestJson(`https://googleads.googleapis.com/v${this.apiVersion}/customers:listAccessibleCustomers`, { headers: this.#headers(accessToken, false), fetchImpl: this.fetchImpl, label: 'Google Ads accessible customers' });
    return { ok: true, connector: 'google_ads', accessibleCustomers: response.data?.resourceNames ?? [] };
  }

  async search(query) {
    if (!query || !String(query).trim()) throw new Error('Google Ads GAQL query is required.');
    const accessToken = await this.tokens.getAccessToken();
    const response = await requestJson(`https://googleads.googleapis.com/v${this.apiVersion}/customers/${this.customerId}/googleAds:searchStream`, { method: 'POST', headers: this.#headers(accessToken, true), body: { query: String(query) }, fetchImpl: this.fetchImpl, label: 'Google Ads GAQL searchStream' });
    return response.data;
  }

  async campaignPerformance({ startDate, endDate, limit = 1000 } = {}) {
    const start = startDate || '30 days ago';
    const end = endDate || 'yesterday';
    return this.search(`SELECT campaign.id, campaign.name, campaign.status, metrics.impressions, metrics.clicks, metrics.ctr, metrics.cost_micros, metrics.conversions, metrics.conversions_value, segments.date FROM campaign WHERE segments.date BETWEEN '${start}' AND '${end}' ORDER BY segments.date DESC LIMIT ${Math.max(1, Math.min(10_000, Number(limit) || 1000))}`);
  }

  #headers(accessToken, includeLogin = true) {
    return { authorization: `Bearer ${accessToken}`, 'developer-token': this.developerToken, ...(includeLogin && this.loginCustomerId ? { 'login-customer-id': this.loginCustomerId } : {}) };
  }
}

function normalizeCustomerId(value) { return String(value || '').replaceAll('-', '').trim() || null; }
