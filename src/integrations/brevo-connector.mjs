import { requestJson, normalizedStatus } from './http-client.mjs';

export class BrevoConnector {
  constructor({ apiKey = process.env.DEVCOURT_BREVO_API_KEY, baseUrl = process.env.DEVCOURT_BREVO_BASE_URL || 'https://api.brevo.com/v3', fetchImpl = globalThis.fetch } = {}) {
    this.apiKey = apiKey || null;
    this.baseUrl = String(baseUrl).replace(/\/$/, '');
    this.fetchImpl = fetchImpl;
  }

  status() {
    let host = null;
    try { host = new URL(this.baseUrl).host; } catch {}
    return normalizedStatus({ id: 'brevo', name: 'Brevo', configured: Boolean(this.apiKey), host, capabilities: ['contacts', 'lists', 'campaigns', 'campaign_reports', 'transactional_events', 'webhooks'], auth: { type: 'api_key', configured: Boolean(this.apiKey) }, message: this.apiKey ? 'Brevo API v3 hazır.' : 'DEVCOURT_BREVO_API_KEY yapılandırılmadı.' });
  }

  async test() {
    const result = await this.#request('/account');
    return { ok: true, connector: 'brevo', account: pick(result.data, ['email', 'companyName', 'plan', 'currency']) };
  }

  async getContacts({ limit = 50, offset = 0, sort = 'desc' } = {}) { return this.#request('/contacts', { limit, offset, sort }); }
  async getContact(identifier) { return this.#request(`/contacts/${encodeURIComponent(identifier)}`); }
  async getLists({ limit = 50, offset = 0, sort = 'desc' } = {}) { return this.#request('/contacts/lists', { limit, offset, sort }); }
  async getCampaigns({ limit = 50, offset = 0, sort = 'desc', status = null } = {}) { return this.#request('/emailCampaigns', { limit, offset, sort, status }); }
  async getCampaignReport(campaignId) { return this.#request(`/emailCampaigns/${encodeURIComponent(campaignId)}/report`); }
  async getTransactionalEvents({ limit = 50, offset = 0, event = null, startDate = null, endDate = null } = {}) { return this.#request('/smtp/statistics/events', { limit, offset, event, startDate, endDate }); }

  async #request(path, query = {}) {
    if (!this.apiKey) throw new Error('Brevo connector is not configured. Set DEVCOURT_BREVO_API_KEY.');
    const response = await requestJson(`${this.baseUrl}${path}`, { query, headers: { 'api-key': this.apiKey }, fetchImpl: this.fetchImpl, label: `Brevo ${path}` });
    return { connector: 'brevo', ...response };
  }
}

function pick(value, keys) { return Object.fromEntries(keys.filter((key) => value?.[key] !== undefined).map((key) => [key, value[key]])); }
