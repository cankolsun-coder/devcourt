import { randomUUID } from 'node:crypto';

export async function requestJson(url, {
  method = 'GET',
  headers = {},
  body,
  timeoutMs = 20_000,
  fetchImpl = globalThis.fetch,
  label = 'HTTP request',
  query = null
} = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl must be a function');
  const target = new URL(String(url));
  if (query && typeof query === 'object') {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') target.searchParams.set(key, String(value));
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(500, Math.min(120_000, Number(timeoutMs) || 20_000)));
  const requestId = randomUUID();
  const startedAt = Date.now();
  try {
    const response = await fetchImpl(target, {
      method,
      headers: { accept: 'application/json', ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal
    });
    const text = await response.text();
    let payload = {};
    try { payload = text ? JSON.parse(text) : {}; } catch { payload = { text: text.slice(0, 100_000) }; }
    if (!response.ok) {
      const message = payload?.error?.message || payload?.message || payload?.error_description || payload?.error || `${label} failed (${response.status})`;
      const error = new Error(String(message));
      error.status = response.status;
      error.requestId = requestId;
      error.payload = redactSecrets(payload);
      throw error;
    }
    return {
      ok: true,
      status: response.status,
      requestId,
      durationMs: Date.now() - startedAt,
      headers: Object.fromEntries(response.headers.entries()),
      data: redactSecrets(payload)
    };
  } catch (error) {
    if (error?.name === 'AbortError') {
      const timeoutError = new Error(`${label} timed out after ${timeoutMs} ms`);
      timeoutError.code = 'INTEGRATION_TIMEOUT';
      timeoutError.requestId = requestId;
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function redactSecrets(value, depth = 0) {
  if (depth > 10) return '[max-depth]';
  if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'number') return value ?? null;
  if (typeof value === 'string') return value.slice(0, 100_000);
  if (Array.isArray(value)) return value.slice(0, 2_000).map((item) => redactSecrets(item, depth + 1));
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).slice(0, 2_000).map(([key, item]) => [
      key,
      /(?:token|secret|password|api[_-]?key|authorization|cookie|access[_-]?token|refresh[_-]?token)/i.test(key) ? '[redacted]' : redactSecrets(item, depth + 1)
    ]));
  }
  return String(value);
}

export function normalizedStatus({ id, name, configured, readOnly = true, host = null, capabilities = [], message = null, auth = null } = {}) {
  return { id, name, configured: Boolean(configured), readOnly, host, capabilities, message, auth };
}
