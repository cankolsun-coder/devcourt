import { createHmac } from 'node:crypto';
import { requestJson, normalizedStatus } from './http-client.mjs';

export class IyzicoConnector {
  constructor({ apiKey = process.env.DEVCOURT_IYZICO_API_KEY, secretKey = process.env.DEVCOURT_IYZICO_SECRET_KEY, baseUrl = process.env.DEVCOURT_IYZICO_BASE_URL || 'https://api.iyzipay.com', fetchImpl = globalThis.fetch } = {}) {
    this.apiKey = apiKey || null;
    this.secretKey = secretKey || null;
    this.baseUrl = String(baseUrl).replace(/\/$/, '');
    this.fetchImpl = fetchImpl;
  }

  status() {
    let host = null;
    try { host = new URL(this.baseUrl).host; } catch {}
    return normalizedStatus({ id: 'iyzico', name: 'iyzico', configured: Boolean(this.apiKey && this.secretKey), host, capabilities: ['payment_detail', 'reporting', 'refund', 'cancel', 'installment'], auth: { type: 'IYZWSv2_HMACSHA256', configured: Boolean(this.apiKey && this.secretKey) }, message: this.apiKey && this.secretKey ? 'iyzico API hazır. Read-only analiz varsayılandır.' : 'DEVCOURT_IYZICO_API_KEY ve DEVCOURT_IYZICO_SECRET_KEY gerekli.' });
  }

  async test() {
    const response = await this.#request('/payment/detail', { locale: 'tr', paymentConversationId: `devcourt-test-${Date.now()}` });
    return { ok: true, connector: 'iyzico', data: response.data };
  }

  async retrievePayment({ paymentId = null, paymentConversationId = null } = {}) {
    if (!paymentId && !paymentConversationId) throw new Error('paymentId or paymentConversationId is required.');
    return this.#request('/payment/detail', { locale: 'tr', ...(paymentId ? { paymentId } : {}), ...(paymentConversationId ? { paymentConversationId } : {}) });
  }

  async reportingDetails({ paymentId = null, paymentConversationId = null } = {}) {
    if (!paymentId && !paymentConversationId) throw new Error('paymentId or paymentConversationId is required.');
    return this.#request('/v2/reporting/payment/details', { locale: 'tr', ...(paymentId ? { paymentId } : {}), ...(paymentConversationId ? { paymentConversationId } : {}) });
  }

  async #request(path, body) {
    if (!this.apiKey || !this.secretKey) throw new Error('iyzico connector is not configured.');
    const randomKey = `${Date.now()}${Math.floor(Math.random() * 1_000_000_000)}`;
    const rawBody = JSON.stringify(body ?? {});
    const signature = createHmac('sha256', this.secretKey).update(`${randomKey}${path}${rawBody}`).digest('hex');
    const authorizationString = `apiKey:${this.apiKey}&randomKey:${randomKey}&signature:${signature}`;
    const authorization = `IYZWSv2 ${Buffer.from(authorizationString, 'utf8').toString('base64')}`;
    return requestJson(`${this.baseUrl}${path}`, { method: 'POST', headers: { authorization, 'x-iyzi-rnd': randomKey }, body, fetchImpl: this.fetchImpl, label: `iyzico ${path}` });
  }
}
