import { BrevoConnector } from './brevo-connector.mjs';
import { ShopifyConnector } from './shopify-connector.mjs';
import { SearchConsoleConnector } from './search-console-connector.mjs';
import { GoogleAdsConnector } from './google-ads-connector.mjs';
import { MetaAdsConnector } from './meta-ads-connector.mjs';
import { IyzicoConnector } from './iyzico-connector.mjs';
import { SupabaseConnector } from './supabase-connector.mjs';
import { BrowserAutomationService } from './browser-automation.mjs';

export function createNativeConnectors({ artifactRoot = './platform-data/artifacts/browser', browserAllowedHosts = process.env.DEVCOURT_BROWSER_ALLOWED_HOSTS } = {}) {
  const browser = new BrowserAutomationService({ artifactRoot, allowedHosts: String(browserAllowedHosts || '').split(',').map((item) => item.trim()).filter(Boolean) });
  return {
    brevo: new BrevoConnector(),
    shopify: new ShopifyConnector(),
    search_console: new SearchConsoleConnector(),
    google_ads: new GoogleAdsConnector(),
    meta_ads: new MetaAdsConnector(),
    iyzico: new IyzicoConnector(),
    supabase: new SupabaseConnector(),
    browser_automation: browser
  };
}

export function publicConnectorStatus(connectors) {
  return Object.fromEntries(Object.entries(connectors).map(([id, connector]) => [id, connector.status()]));
}

export async function testConnector(connectors, id, args = {}) {
  const connector = connectors[id];
  if (!connector) throw new Error(`Unknown integration connector: ${id}`);
  if (typeof connector.test !== 'function') throw new Error(`Connector ${id} does not expose a test operation.`);
  return connector.test(args);
}
