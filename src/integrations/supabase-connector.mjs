import { requestJson, normalizedStatus } from './http-client.mjs';

export class SupabaseConnector {
  constructor({ url = process.env.DEVCOURT_SUPABASE_URL, key = process.env.DEVCOURT_SUPABASE_SERVICE_ROLE_KEY || process.env.DEVCOURT_SUPABASE_ANON_KEY, schema = process.env.DEVCOURT_SUPABASE_SCHEMA || 'public', fetchImpl = globalThis.fetch } = {}) {
    this.url = String(url || '').replace(/\/$/, '') || null;
    this.key = key || null;
    this.schema = schema;
    this.fetchImpl = fetchImpl;
  }

  status() {
    let host = null;
    try { host = this.url ? new URL(this.url).host : null; } catch {}
    return normalizedStatus({ id: 'supabase', name: 'Supabase', configured: Boolean(this.url && this.key), host, capabilities: ['rest_tables', 'views', 'metrics', 'health'], auth: { type: 'postgrest_api_key', configured: Boolean(this.key) }, message: this.url && this.key ? 'Supabase Data REST API hazır.' : 'DEVCOURT_SUPABASE_URL ve bir Supabase API key gerekli.' });
  }

  async test() {
    if (!this.url || !this.key) throw new Error('Supabase connector is not configured.');
    const response = await requestJson(`${this.url}/rest/v1/`, { headers: { apikey: this.key, authorization: `Bearer ${this.key}` }, fetchImpl: this.fetchImpl, label: 'Supabase REST schema' });
    return { ok: true, connector: 'supabase', schema: response.data };
  }

  async readTable(table, { select = '*', filters = {}, limit = 100, order = null } = {}) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(table))) throw new Error('Unsafe Supabase table name.');
    const query = { select, limit };
    if (order) query.order = order;
    for (const [key, value] of Object.entries(filters)) {
      if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(key)) throw new Error(`Unsafe Supabase filter column: ${key}`);
      query[key] = String(value);
    }
    const response = await requestJson(`${this.url}/rest/v1/${encodeURIComponent(table)}`, { query, headers: { apikey: this.key, authorization: `Bearer ${this.key}`, 'Accept-Profile': this.schema }, fetchImpl: this.fetchImpl, label: `Supabase table ${table}` });
    return { connector: 'supabase', table, rows: response.data, count: Array.isArray(response.data) ? response.data.length : 0 };
  }

  async metrics({ table, dateColumn = 'created_at', valueColumn = null, statusColumn = null, statusValue = null, days = 30 } = {}) {
    if (!table) throw new Error('table is required.');
    const since = new Date(Date.now() - Math.max(1, Number(days) || 30) * 86400000).toISOString();
    const filters = { [`${dateColumn}`]: `gte.${since}` };
    if (statusColumn && statusValue !== null) filters[statusColumn] = `eq.${statusValue}`;
    const data = await this.readTable(table, { select: valueColumn ? `${dateColumn},${valueColumn}` : dateColumn, filters, limit: 5000, order: `${dateColumn}.desc` });
    const values = Array.isArray(data.rows) ? data.rows : [];
    return { connector: 'supabase', table, days, since, rowCount: values.length, values };
  }
}
