import { requestJson, normalizedStatus } from './http-client.mjs';

export class MetaAdsConnector {
  constructor({ accessToken = process.env.DEVCOURT_META_ACCESS_TOKEN, adAccountId = process.env.DEVCOURT_META_AD_ACCOUNT_ID, apiVersion = process.env.DEVCOURT_META_API_VERSION || 'v25.0', fetchImpl = globalThis.fetch } = {}) {
    this.accessToken = accessToken || null;
    this.adAccountId = String(adAccountId || '').replace(/^act_/, '') || null;
    this.apiVersion = apiVersion.replace(/^v/, 'v');
    this.fetchImpl = fetchImpl;
  }

  status() {
    return normalizedStatus({ id: 'meta_ads', name: 'Meta Ads', configured: Boolean(this.accessToken && this.adAccountId), host: 'graph.facebook.com', capabilities: ['insights', 'campaigns', 'adsets', 'ads'], auth: { type: 'access_token', configured: Boolean(this.accessToken) }, message: this.accessToken && this.adAccountId ? `Meta Graph API ${this.apiVersion} hazır.` : 'DEVCOURT_META_ACCESS_TOKEN ve DEVCOURT_META_AD_ACCOUNT_ID gerekli.' });
  }

  async test() { return this.#request(`/${this.adAccountId}`, { fields: 'id,name,account_status,currency' }); }

  async insights({ level = 'campaign', datePreset = 'last_30d', fields = ['campaign_id','campaign_name','impressions','clicks','ctr','spend','actions','purchase_roas'], timeRange = null, limit = 500 } = {}) {
    return this.#request(`/${this.adAccountId}/insights`, { level, date_preset: datePreset, fields: fields.join(','), limit, ...(timeRange ? { time_range: JSON.stringify(timeRange) } : {}) });
  }

  async campaigns({ limit = 100 } = {}) { return this.#request(`/${this.adAccountId}/campaigns`, { fields: 'id,name,status,objective,daily_budget,lifetime_budget,start_time,stop_time', limit }); }

  async #request(path, query = {}) {
    if (!this.accessToken || !this.adAccountId) throw new Error('Meta Ads connector is not configured.');
    return requestJson(`https://graph.facebook.com/${this.apiVersion}${path}`, { query: { ...query, access_token: this.accessToken }, fetchImpl: this.fetchImpl, label: `Meta Ads ${path}` });
  }
}
