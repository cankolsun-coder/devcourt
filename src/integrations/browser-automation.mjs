import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { normalizedStatus } from './http-client.mjs';

export class BrowserAutomationService {
  constructor({ allowedHosts = parseHosts(process.env.DEVCOURT_BROWSER_ALLOWED_HOSTS), artifactRoot = process.env.DEVCOURT_BROWSER_ARTIFACT_ROOT || './platform-data/artifacts/browser', playwright = null } = {}) {
    this.allowedHosts = new Set(allowedHosts);
    this.artifactRoot = path.resolve(artifactRoot);
    this.playwright = playwright;
  }

  async #load() {
    if (this.playwright) return this.playwright;
    try { this.playwright = await import('playwright'); return this.playwright; }
    catch { throw new Error('Playwright is not installed. Run npm install and npx playwright install chromium.'); }
  }

  status() {
    return normalizedStatus({ id: 'browser_automation', name: 'Playwright Browser Automation', configured: Boolean(this.allowedHosts.size), host: [...this.allowedHosts].join(', ') || null, capabilities: ['navigate', 'click', 'fill', 'screenshot', 'accessibility_snapshot', 'trace', 'assertions'], auth: { type: 'host_allowlist', configured: Boolean(this.allowedHosts.size) }, message: this.allowedHosts.size ? 'Browser Agent allowlist hazır.' : 'DEVCOURT_BROWSER_ALLOWED_HOSTS yapılandırılmadı.' });
  }

  async test({ url = null } = {}) {
    const target = url || (this.allowedHosts.size ? `https://${[...this.allowedHosts][0]}` : null);
    if (!target) throw new Error('Browser test URL is required when no allowlisted host is configured.');
    const result = await this.run({ url: target, steps: [{ action: 'assert_title' }], capture: true });
    return { ok: true, connector: 'browser_automation', title: result.title, url: result.url, screenshot: result.screenshot };
  }

  async run({ url, steps = [], capture = true, trace = true, timeoutMs = 30_000, viewport = { width: 1440, height: 900 } } = {}) {
    this.#assertAllowed(url);
    const pw = await this.#load();
    const browser = await pw.chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const id = `BROW-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const root = path.join(this.artifactRoot, id);
    await mkdir(root, { recursive: true });
    const events = [];
    const startedAt = Date.now();
    try {
      if (trace) await context.tracing.start({ screenshots: true, snapshots: true, sources: false });
      await this.#step(page, { action: 'goto', url, timeoutMs }, events);
      for (const step of steps) await this.#step(page, step, events);
      let screenshot = null;
      if (capture) {
        screenshot = path.join(root, 'page.png');
        await page.screenshot({ path: screenshot, fullPage: true });
      }
      const snapshot = await page.locator('body').innerText({ timeout: timeoutMs }).catch(() => '');
      let tracePath = null;
      if (trace) { tracePath = path.join(root, 'trace.zip'); await context.tracing.stop({ path: tracePath }); }
      return { id, ok: true, url: page.url(), title: await page.title(), screenshot, tracePath, text: snapshot.slice(0, 100_000), events, durationMs: Date.now() - startedAt, artifactRoot: root };
    } catch (error) {
      const screenshot = path.join(root, 'failure.png');
      await page.screenshot({ path: screenshot, fullPage: true }).catch(() => undefined);
      await context.tracing.stop({ path: path.join(root, 'failure-trace.zip') }).catch(() => undefined);
      error.browserRun = { id, screenshot, artifactRoot: root, events };
      throw error;
    } finally {
      await browser.close();
    }
  }

  #assertAllowed(rawUrl) {
    const url = new URL(String(rawUrl));
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Browser Agent yalnızca HTTP(S) URL kabul eder.');
    if (!this.allowedHosts.has(url.hostname)) throw new Error(`Browser Agent host allowlist dışında: ${url.hostname}`);
  }

  async #step(page, step, events) {
    const startedAt = Date.now();
    const action = step.action;
    try {
      if (action === 'goto') await page.goto(step.url, { waitUntil: step.waitUntil || 'domcontentloaded', timeout: step.timeoutMs || 30_000 });
      else if (action === 'click') await page.locator(step.selector).click({ timeout: step.timeoutMs || 30_000 });
      else if (action === 'fill') await page.locator(step.selector).fill(String(step.value ?? ''), { timeout: step.timeoutMs || 30_000 });
      else if (action === 'press') await page.locator(step.selector).press(String(step.key), { timeout: step.timeoutMs || 30_000 });
      else if (action === 'wait') await page.waitForTimeout(Math.min(10_000, Math.max(0, Number(step.ms) || 0)));
      else if (action === 'assert_visible') await page.locator(step.selector).isVisible({ timeout: step.timeoutMs || 30_000 }).then((visible) => { if (!visible) throw new Error(`Element not visible: ${step.selector}`); });
      else if (action === 'assert_text') await page.locator(step.selector).filter({ hasText: String(step.text) }).count().then((count) => { if (!count) throw new Error(`Expected text not found: ${step.text}`); });
      else if (action === 'assert_title') await page.title();
      else throw new Error(`Unsupported browser action: ${action}`);
      events.push({ action, ok: true, at: new Date().toISOString(), durationMs: Date.now() - startedAt, selector: step.selector ?? null });
    } catch (error) {
      events.push({ action, ok: false, at: new Date().toISOString(), durationMs: Date.now() - startedAt, selector: step.selector ?? null, error: error.message });
      throw error;
    }
  }
}

function parseHosts(value) { return String(value || '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean); }
