import { requestJson, normalizedStatus } from './http-client.mjs';

export class ShopifyConnector {
  constructor({ shop = process.env.DEVCOURT_SHOPIFY_SHOP, accessToken = process.env.DEVCOURT_SHOPIFY_ACCESS_TOKEN, apiVersion = process.env.DEVCOURT_SHOPIFY_API_VERSION || '2026-07', fetchImpl = globalThis.fetch } = {}) {
    this.shop = normalizeShop(shop);
    this.accessToken = accessToken || null;
    this.apiVersion = apiVersion;
    this.fetchImpl = fetchImpl;
  }

  status() {
    return normalizedStatus({ id: 'shopify', name: 'Shopify Admin', configured: Boolean(this.shop && this.accessToken), host: this.shop ? `${this.shop}.myshopify.com` : null, capabilities: ['products', 'orders', 'inventory', 'discounts', 'webhooks', 'graphql_admin'], auth: { type: 'admin_api_access_token', configured: Boolean(this.accessToken) }, message: this.shop && this.accessToken ? `Admin GraphQL API ${this.apiVersion} hazır.` : 'DEVCOURT_SHOPIFY_SHOP ve DEVCOURT_SHOPIFY_ACCESS_TOKEN gerekli.' });
  }

  async test() {
    const data = await this.query('query { shop { name myshopifyDomain } }');
    return { ok: true, connector: 'shopify', shop: data.data?.shop ?? null };
  }

  async query(query, variables = {}) {
    if (!this.shop || !this.accessToken) throw new Error('Shopify connector is not configured.');
    const url = `https://${this.shop}.myshopify.com/admin/api/${this.apiVersion}/graphql.json`;
    const response = await requestJson(url, { method: 'POST', headers: { 'X-Shopify-Access-Token': this.accessToken }, body: { query, variables }, fetchImpl: this.fetchImpl, label: 'Shopify Admin GraphQL' });
    if (Array.isArray(response.data?.errors) && response.data.errors.length) throw new Error(`Shopify GraphQL: ${response.data.errors.map((item) => item.message).join(' · ')}`);
    return response.data;
  }

  async getProducts({ first = 50, query = null } = {}) {
    return this.query(`query Products($first:Int!,$query:String){products(first:$first,query:$query){nodes{id title handle status totalInventory variants(first:20){nodes{id title price inventoryQuantity}}}}}`, { first, query });
  }

  async getOrders({ first = 50, query = null } = {}) {
    return this.query(`query Orders($first:Int!,$query:String){orders(first:$first,query:$query,sortKey:CREATED_AT,reverse:true){nodes{id name createdAt displayFinancialStatus displayFulfillmentStatus currentTotalPriceSet{shopMoney{amount currencyCode}} lineItems(first:50){nodes{title quantity sku}}}}}`, { first, query });
  }

  async getInventory({ first = 50 } = {}) {
    return this.query(`query Inventory($first:Int!){inventoryItems(first:$first){nodes{id sku tracked inventoryLevels(first:20){nodes{available location{id name}}}}}}`, { first });
  }
}

function normalizeShop(value) {
  const raw = String(value || '').trim().replace(/^https?:\/\//, '').replace(/\.myshopify\.com.*$/, '').replace(/\/$/, '');
  return raw || null;
}
