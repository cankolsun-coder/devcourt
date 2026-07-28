import { lookup } from 'node:dns/promises';
import net from 'node:net';
import { analyzeProductMarket } from '../market-intelligence-engine.mjs';
import { ReadOnlyJsonConnector } from '../integrations/read-only-json-connector.mjs';
import { TOOL_RISK } from './contracts.mjs';

export class ToolApprovalRequiredError extends Error {
  constructor(tool, reason) {
    super(`Human approval required for tool ${tool.id}: ${reason}`);
    this.name = 'ToolApprovalRequiredError';
    this.tool = tool;
    this.reason = reason;
    this.code = 'TOOL_APPROVAL_REQUIRED';
  }
}

export class ToolRegistry {
  constructor({ tools = [] } = {}) {
    this.tools = new Map();
    for (const tool of tools) this.register(tool);
  }

  register(tool) {
    if (!tool?.id || typeof tool.handler !== 'function') throw new TypeError('Tool id and handler are required');
    if (!TOOL_RISK.includes(tool.risk)) throw new TypeError(`Unsupported tool risk: ${tool.risk}`);
    if (this.tools.has(tool.id)) throw new Error(`Tool already registered: ${tool.id}`);
    this.tools.set(tool.id, Object.freeze({ ...tool }));
    return tool;
  }

  get(id) { return this.tools.get(id) ?? null; }
  list() { return [...this.tools.values()].map(({ handler, ...publicTool }) => publicTool); }

  authorize(id, context = {}) {
    const tool = this.get(id);
    if (!tool) throw new Error(`Unknown tool: ${id}`);
    if (tool.risk === 'read') return { allowed: true, requiresApproval: false, reason: null };
    if (tool.risk === 'external') return { allowed: true, requiresApproval: context.allowExternalTools !== true, reason: 'Dış sistem erişimi açıkça etkinleştirilmedi.' };
    if (tool.risk === 'write') {
      const protectedPath = context.protectedPath === true;
      const highRisk = ['high', 'critical'].includes(context.risk);
      return { allowed: true, requiresApproval: protectedPath || highRisk, reason: protectedPath ? 'Protected path değişikliği.' : 'Yüksek riskli yazma işlemi.' };
    }
    return { allowed: true, requiresApproval: true, reason: 'Geri döndürülemez işlem.' };
  }

  async execute(id, args = {}, context = {}) {
    const tool = this.get(id);
    if (!tool) throw new Error(`Unknown tool: ${id}`);
    const authorization = this.authorize(id, context);
    if (!authorization.allowed) throw new Error(`Tool denied: ${id}`);
    if (authorization.requiresApproval && context.approvalGranted !== true) throw new ToolApprovalRequiredError(tool, authorization.reason);
    const startedAt = Date.now();
    await context.onEvent?.({ type: 'tool_call', tool: id, risk: tool.risk, args: redactArgs(id, args), at: new Date().toISOString() });
    try {
      const result = await tool.handler(args, context);
      await context.onEvent?.({ type: 'tool_result', tool: id, ok: true, durationMs: Date.now() - startedAt, at: new Date().toISOString() });
      return result;
    } catch (error) {
      await context.onEvent?.({ type: 'tool_result', tool: id, ok: false, durationMs: Date.now() - startedAt, error: error.message, at: new Date().toISOString() });
      throw error;
    }
  }
}

export function createDefaultToolRegistry({ ga4Connector, crmConnector = null, marketingConnector = null, nativeConnectors = {} } = {}) {
  const registry = new ToolRegistry();
  registry.register({
    id: 'browser.fetch', name: 'Safe Web Fetch', description: 'İzin verilen HTTPS sayfasını salt okunur olarak getirir.', risk: 'external',
    capabilities: ['web_fetch'], handler: async ({ url, maxBytes = 300_000 }) => safeFetch(url, { maxBytes })
  });
  registry.register({
    id: 'analytics.ga4_report', name: 'GA4 Read Report', description: 'GA4 Data API üzerinden salt okunur rapor çalıştırır.', risk: 'external',
    capabilities: ['ga4_read'], handler: async (args) => {
      if (!ga4Connector) throw new Error('GA4 connector unavailable');
      return ga4Connector.runReport(args);
    }
  });
  registry.register({
    id: 'commerce.market_analyze', name: 'Commerce Market Analysis', description: 'Ürün ve rakip tekliflerini deterministik olarak analiz eder.', risk: 'read',
    capabilities: ['market_analysis'], handler: async (args) => analyzeProductMarket(args)
  });
  registry.register({
    id: 'crm.read_summary', name: 'CRM Read Summary', description: 'Yapılandırılmış CRM endpointinden salt okunur müşteri yaşam döngüsü kanıtı alır.', risk: 'external',
    capabilities: ['crm_audit'], handler: async (args) => { if (!crmConnector) throw new Error('CRM connector unavailable'); return crmConnector.read(args); }
  });
  registry.register({
    id: 'marketing.read_campaigns', name: 'Marketing Campaign Read', description: 'Yapılandırılmış marketing endpointinden salt okunur kampanya kanıtı alır.', risk: 'external',
    capabilities: ['campaign_analysis'], handler: async (args) => { if (!marketingConnector) throw new Error('Marketing connector unavailable'); return marketingConnector.read(args); }
  });
  registry.register({
    id: 'delivery.github_pr', name: 'GitHub Pull Request Delivery', description: 'Onaylanmış değişikliği GitHub PR olarak teslim eder.', risk: 'irreversible',
    capabilities: ['github_pr'], handler: async (_args, context) => context.deliveryService.createGitHubPullRequest(_args)
  });

  const native = [
    ['brevo.read_campaigns', 'Brevo Campaign Read', 'Brevo kampanya performansını read-only getirir.', 'campaign_analysis', (args) => nativeConnectors.brevo?.getCampaigns(args)],
    ['brevo.read_contacts', 'Brevo Contact Read', 'Brevo müşteri/segment sinyalini read-only getirir.', 'crm_audit', (args) => nativeConnectors.brevo?.getContacts(args)],
    ['shopify.read_products', 'Shopify Product Read', 'Shopify ürün kataloğu ve stok sinyallerini read-only getirir.', 'commerce_audit', (args) => nativeConnectors.shopify?.getProducts(args)],
    ['shopify.read_orders', 'Shopify Order Read', 'Shopify sipariş performansını read-only getirir.', 'commerce_audit', (args) => nativeConnectors.shopify?.getOrders(args)],
    ['shopify.read_inventory', 'Shopify Inventory Read', 'Shopify envanter durumunu read-only getirir.', 'inventory_audit', (args) => nativeConnectors.shopify?.getInventory(args)],
    ['search_console.query', 'Search Console Query', 'Google Search Console organik arama kanıtı üretir.', 'seo_audit', (args) => nativeConnectors.search_console?.querySearchAnalytics(args)],
    ['search_console.inspect_url', 'Search Console URL Inspection', 'Google indeks durumunu read-only kontrol eder.', 'seo_audit', (args) => nativeConnectors.search_console?.inspectUrl(args)],
    ['google_ads.campaign_performance', 'Google Ads Campaign Performance', 'Google Ads kampanya performansını GAQL ile getirir.', 'paid_media_audit', (args) => nativeConnectors.google_ads?.campaignPerformance(args)],
    ['meta_ads.insights', 'Meta Ads Insights', 'Meta Ads kampanya/adset performansını getirir.', 'paid_media_audit', (args) => nativeConnectors.meta_ads?.insights(args)],
    ['iyzico.payment_report', 'iyzico Payment Report', 'iyzico ödeme ve iade durumlarını read-only raporlar.', 'payment_audit', (args) => nativeConnectors.iyzico?.reportingDetails(args)],
    ['supabase.read_table', 'Supabase Data Read', 'Supabase Data REST API üzerinden tablo/view verisini read-only getirir.', 'data_audit', (args) => nativeConnectors.supabase?.readTable(args.table, args)],
    ['browser.playwright', 'Playwright Browser Automation', 'Allowlist içindeki web sitesinde gerçek browser automation çalıştırır.', 'browser_automation', (args) => nativeConnectors.browser_automation?.run(args)]
  ];
  for (const [id, name, description, capability, handler] of native) {
    registry.register({ id, name, description, risk: 'external', capabilities: [capability], handler: async (args) => {
      const result = await handler(args);
      if (result === undefined || result === null) throw new Error(`${id} connector unavailable or not configured.`);
      return result;
    }});
  }
  return registry;
}

async function safeFetch(rawUrl, { maxBytes = 300_000 } = {}) {
  const url = new URL(String(rawUrl));
  if (url.protocol !== 'https:') throw new Error('Browser Agent yalnızca HTTPS URL kabul eder.');
  if (isBlockedHostname(url.hostname)) throw new Error('Private/local network hedefleri Browser Agent tarafından engellenir.');
  const addresses = await lookup(url.hostname, { all: true }).catch(() => []);
  if (addresses.some((item) => isPrivateIp(item.address))) throw new Error('URL private network adresine çözülüyor; istek engellendi.');
  const response = await fetch(url, { redirect: 'manual', headers: { accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1', 'user-agent': 'DevCourt-Browser-Agent/0.9' } });
  const text = await readLimited(response, Math.max(1, Math.min(1_000_000, Number(maxBytes) || 300_000)));
  return { ok: response.ok, status: response.status, url: response.url || url.toString(), contentType: response.headers.get('content-type'), text, truncated: text.length >= maxBytes };
}

async function readLimited(response, maxBytes) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0; let text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      const remaining = Math.max(0, maxBytes - (total - value.byteLength));
      text += decoder.decode(value.slice(0, remaining), { stream: true });
      await reader.cancel();
      break;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text.slice(0, maxBytes);
}

function isBlockedHostname(hostname) {
  const host = String(hostname).toLowerCase();
  return host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host === '0.0.0.0';
}

function isPrivateIp(value) {
  const ip = String(value);
  if (net.isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 169 && b === 254 || a === 192 && b === 168 || a === 172 && b >= 16 && b <= 31;
  }
  if (net.isIP(ip) === 6) {
    const lower = ip.toLowerCase();
    return lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:');
  }
  return false;
}

function redactArgs(id, args) {
  if (id === 'delivery.github_pr') return { ...args, token: undefined };
  return args;
}

export function createDefaultReadOnlyConnectors() {
  return {
    crm: new ReadOnlyJsonConnector({ id: 'crm_readonly', name: 'CRM Read-only Connector', endpoint: process.env.DEVCOURT_CRM_READ_URL, token: process.env.DEVCOURT_CRM_READ_TOKEN }),
    marketing: new ReadOnlyJsonConnector({ id: 'marketing_readonly', name: 'Marketing Read-only Connector', endpoint: process.env.DEVCOURT_MARKETING_READ_URL, token: process.env.DEVCOURT_MARKETING_READ_TOKEN })
  };
}
