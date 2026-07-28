export class ReadOnlyJsonConnector {
  constructor({ id, name, endpoint = '', token = '', timeoutMs = 10_000, headers = {} } = {}) {
    this.id = id;
    this.name = name;
    this.endpoint = String(endpoint).trim();
    this.token = String(token);
    this.timeoutMs = Number.isFinite(Number(timeoutMs)) ? Math.max(1_000, Math.min(60_000, Number(timeoutMs))) : 10_000;
    this.headers = { ...headers };
  }

  status() {
    let url = null;
    try { url = this.endpoint ? new URL(this.endpoint) : null; } catch {}
    return {
      id: this.id,
      name: this.name,
      configured: Boolean(url && ['https:', 'http:'].includes(url.protocol)),
      host: url?.host ?? null,
      tokenConfigured: Boolean(this.token),
      readOnly: true
    };
  }

  async read(params = {}) {
    const status = this.status();
    if (!status.configured) throw new Error(`${this.name} connector is not configured.`);
    const url = new URL(this.endpoint);
    for (const [key, value] of Object.entries(params.query ?? {})) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: { accept: 'application/json', ...this.headers, ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
        signal: controller.signal
      });
      const payload = await response.json().catch(async () => ({ text: (await response.text()).slice(0, 20_000) }));
      if (!response.ok) throw new Error(`${this.name} returned HTTP ${response.status}`);
      return { connector: this.id, statusCode: response.status, data: sanitize(payload) };
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error(`${this.name} connector timed out after ${this.timeoutMs} ms`);
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}

function sanitize(value, depth = 0) {
  if (depth > 8) return '[max-depth]';
  if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'number') return value ?? null;
  if (typeof value === 'string') return value.slice(0, 50_000);
  if (Array.isArray(value)) return value.slice(0, 1_000).map((item) => sanitize(item, depth + 1));
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).slice(0, 1_000).map(([key, item]) => [key, /(?:token|secret|password|api[_-]?key|authorization|cookie)/i.test(key) ? '[redacted]' : sanitize(item, depth + 1)]));
  return String(value);
}
