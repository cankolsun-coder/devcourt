import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_PAYLOAD_BYTES = 1_000_000;

export class N8nWebhookConnector {
  constructor({
    webhookUrl = process.env.DEVCOURT_N8N_WEBHOOK_URL ?? '',
    secret = process.env.DEVCOURT_N8N_WEBHOOK_SECRET ?? '',
    timeoutMs = Number(process.env.DEVCOURT_N8N_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS)
  } = {}) {
    this.id = 'n8n_webhook';
    this.name = 'n8n Webhook Adapter';
    this.webhookUrl = String(webhookUrl).trim();
    this.secret = String(secret);
    this.timeoutMs = Number.isFinite(timeoutMs) ? Math.max(1_000, Math.min(60_000, timeoutMs)) : DEFAULT_TIMEOUT_MS;
  }

  status() {
    let url = null;
    try { url = this.webhookUrl ? new URL(this.webhookUrl) : null; } catch {}
    const configured = Boolean(url && ['http:', 'https:'].includes(url.protocol));
    return {
      id: this.id,
      name: this.name,
      configured,
      signed: configured && Boolean(this.secret),
      host: configured ? url.host : null,
      message: configured
        ? `n8n webhook hazır${this.secret ? ' · HMAC imzalı' : ' · imzasız geliştirme modu'}`
        : 'DEVCOURT_N8N_WEBHOOK_URL yapılandırılmadı.'
    };
  }

  async send(event, payload, { deliveryId = randomUUID() } = {}) {
    const status = this.status();
    if (!status.configured) throw new Error('n8n webhook is not configured');
    const timestamp = new Date().toISOString();
    const bodyObject = {
      schemaVersion: 1,
      event: normalizeEvent(event),
      deliveryId,
      occurredAt: timestamp,
      source: 'devcourt',
      payload: sanitizePayload(payload)
    };
    const body = JSON.stringify(bodyObject);
    if (Buffer.byteLength(body, 'utf8') > MAX_PAYLOAD_BYTES) throw new Error('n8n payload exceeds the 1 MB safety limit');
    const signature = this.secret ? signBody(this.secret, timestamp, body) : null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const started = Date.now();
    try {
      const response = await fetch(this.webhookUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'DevCourt/0.7.0',
          'x-devcourt-event': bodyObject.event,
          'x-devcourt-delivery': deliveryId,
          'x-devcourt-timestamp': timestamp,
          ...(signature ? { 'x-devcourt-signature-256': signature } : {})
        },
        body,
        signal: controller.signal
      });
      const text = (await response.text()).slice(0, 4_000);
      if (!response.ok) throw new Error(`n8n returned HTTP ${response.status}: ${text}`);
      return { ok: true, event: bodyObject.event, deliveryId, statusCode: response.status, durationMs: Date.now() - started, response: text };
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error(`n8n webhook timed out after ${this.timeoutMs} ms`);
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}

export function verifyN8nDevCourtSignature({ secret, timestamp, rawBody, signature }) {
  if (!secret || !timestamp || !signature) return false;
  const expected = signBody(secret, timestamp, rawBody);
  const left = Buffer.from(expected);
  const right = Buffer.from(String(signature));
  return left.length === right.length && timingSafeEqual(left, right);
}

function signBody(secret, timestamp, body) {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

function normalizeEvent(value) {
  const event = String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '_').slice(0, 120);
  if (!event) throw new Error('event is required');
  return event;
}

function sanitizePayload(value, depth = 0) {
  if (depth > 12) return '[max-depth]';
  if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'number') return value ?? null;
  if (typeof value === 'string') return redactString(value).slice(0, 100_000);
  if (Array.isArray(value)) return value.slice(0, 2_000).map((item) => sanitizePayload(item, depth + 1));
  if (typeof value === 'object') {
    const output = {};
    for (const [key, item] of Object.entries(value).slice(0, 2_000)) {
      if (isSecretKey(key)) output[key] = '[redacted]';
      else output[key] = sanitizePayload(item, depth + 1);
    }
    return output;
  }
  return String(value);
}

function isSecretKey(key) {
  return /(?:secret|token|password|api[_-]?key|authorization|cookie|private[_-]?key)/i.test(String(key));
}

function redactString(value) {
  return String(value)
    .replace(/\b(?:sk|ghp|github_pat|xox[baprs])[-_a-zA-Z0-9]{12,}\b/g, '[redacted-token]')
    .replace(/-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g, '[redacted-private-key]');
}
