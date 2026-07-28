import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const BUILTIN_PROVIDER_DEFAULTS = Object.freeze({
  ollama_local: providerDefault({ enabled: true, local: true, priority: 10, allowModes: ['advisory', 'fix'], maxRisk: 'high', model: process.env.DEVCOURT_OLLAMA_MODEL ?? '' }),
  lm_studio_local: providerDefault({ enabled: false, local: true, priority: 20, allowModes: ['advisory', 'fix'], maxRisk: 'high', baseUrl: 'http://127.0.0.1:1234/v1' }),
  jan_local: providerDefault({ enabled: false, local: true, priority: 30, allowModes: ['advisory', 'fix'], maxRisk: 'medium', baseUrl: 'http://127.0.0.1:1337/v1', apiKeyEnv: 'DEVCOURT_JAN_API_KEY' }),
  llama_cpp_local: providerDefault({ enabled: false, local: true, priority: 40, allowModes: ['advisory', 'fix'], maxRisk: 'medium', baseUrl: 'http://127.0.0.1:8080/v1' }),
  localai_local: providerDefault({ enabled: false, local: true, priority: 50, allowModes: ['advisory', 'fix'], maxRisk: 'high', baseUrl: 'http://127.0.0.1:8080/v1', apiKeyEnv: 'DEVCOURT_LOCALAI_API_KEY' }),
  claude_code_cli: providerDefault({ enabled: false, local: false, priority: 80, allowModes: ['advisory', 'fix'], maxRisk: 'critical', dailyBudgetUsd: 0, monthlyBudgetUsd: 0 }),
  claude_agent_sdk: providerDefault({ enabled: false, local: false, priority: 90, allowModes: ['advisory', 'fix'], maxRisk: 'critical', dailyBudgetUsd: 0, monthlyBudgetUsd: 0 })
});

const DEFAULT_STATE = Object.freeze({
  schemaVersion: 1,
  routing: {
    strategy: 'balanced',
    fallbackEnabled: true,
    cloudFallbackEnabled: false,
    defaultAdvisoryProvider: 'auto',
    defaultFixProvider: 'auto',
    maxConcurrentAiJobs: 1,
    preferLocalForSensitiveCode: true,
    requireManualCloudEnable: true
  },
  providers: BUILTIN_PROVIDER_DEFAULTS,
  customProviders: []
});

export class ProviderSettingsStore {
  constructor(filePath) {
    this.filePath = path.resolve(filePath);
    this.writeQueue = Promise.resolve();
  }

  async read() {
    try {
      const raw = JSON.parse(await readFile(this.filePath, 'utf8'));
      return normalizeState(raw);
    } catch (error) {
      if (error?.code === 'ENOENT') return structuredClone(DEFAULT_STATE);
      throw error;
    }
  }

  async updateRouting(patch = {}) {
    const state = await this.read();
    const routing = normalizeRouting({ ...state.routing, ...patch });
    await this.#write({ ...state, routing });
    return routing;
  }

  async updateProvider(providerId, patch = {}) {
    const state = await this.read();
    if (!state.providers[providerId] && !state.customProviders.some((item) => item.id === providerId)) throw new Error('Provider not found');
    if (state.providers[providerId]) {
      const providers = { ...state.providers, [providerId]: normalizeProviderConfig({ ...state.providers[providerId], ...patch }) };
      await this.#write({ ...state, providers });
      return providers[providerId];
    }
    const customProviders = state.customProviders.map((item) => item.id === providerId ? normalizeCustomProvider({ ...item, ...patch, id: providerId }) : item);
    await this.#write({ ...state, customProviders });
    return customProviders.find((item) => item.id === providerId);
  }

  async addCustomProvider(input) {
    const state = await this.read();
    const provider = normalizeCustomProvider(input);
    if (state.providers[provider.id] || state.customProviders.some((item) => item.id === provider.id)) throw new Error('Provider id already exists');
    await this.#write({ ...state, customProviders: [...state.customProviders, provider] });
    return provider;
  }

  async removeCustomProvider(providerId) {
    const state = await this.read();
    const customProviders = state.customProviders.filter((item) => item.id !== providerId);
    if (customProviders.length === state.customProviders.length) return false;
    await this.#write({ ...state, customProviders });
    return true;
  }

  async #write(state) {
    const normalized = normalizeState(state);
    const operation = this.writeQueue.then(async () => {
      await mkdir(path.dirname(this.filePath), { recursive: true });
      const temporary = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(temporary, `${JSON.stringify(normalized, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      await rename(temporary, this.filePath);
      return normalized;
    });
    this.writeQueue = operation.catch(() => undefined);
    return operation;
  }
}

export function publicProviderSettings(state) {
  const normalized = normalizeState(state);
  return {
    schemaVersion: normalized.schemaVersion,
    routing: normalized.routing,
    providers: Object.fromEntries(Object.entries(normalized.providers).map(([id, config]) => [id, sanitizeProviderConfig(config)])),
    customProviders: normalized.customProviders.map(sanitizeProviderConfig)
  };
}

function providerDefault(input) {
  return normalizeProviderConfig(input);
}

function normalizeState(value) {
  const input = value && typeof value === 'object' ? value : {};
  const providerInput = input.providers && typeof input.providers === 'object' ? input.providers : {};
  const providers = {};
  for (const [id, defaults] of Object.entries(BUILTIN_PROVIDER_DEFAULTS)) providers[id] = normalizeProviderConfig({ ...defaults, ...(providerInput[id] ?? {}) });
  return {
    schemaVersion: 1,
    routing: normalizeRouting(input.routing),
    providers,
    customProviders: (Array.isArray(input.customProviders) ? input.customProviders : []).map(normalizeCustomProvider)
  };
}

function normalizeRouting(value = {}) {
  return {
    strategy: ['local_first', 'quality_first', 'balanced', 'cost_first', 'manual'].includes(value.strategy) ? value.strategy : 'balanced',
    fallbackEnabled: value.fallbackEnabled !== false,
    cloudFallbackEnabled: value.cloudFallbackEnabled === true,
    defaultAdvisoryProvider: text(value.defaultAdvisoryProvider, 'auto'),
    defaultFixProvider: text(value.defaultFixProvider, 'auto'),
    maxConcurrentAiJobs: bounded(value.maxConcurrentAiJobs, 1, 4, 1),
    preferLocalForSensitiveCode: value.preferLocalForSensitiveCode !== false,
    requireManualCloudEnable: value.requireManualCloudEnable !== false
  };
}

function normalizeProviderConfig(value = {}) {
  return {
    enabled: value.enabled === true,
    local: value.local === true,
    priority: bounded(value.priority, 1, 999, 100),
    allowModes: unique(value.allowModes).filter((item) => ['advisory', 'fix', 'review'].includes(item)),
    maxRisk: ['low', 'medium', 'high', 'critical'].includes(value.maxRisk) ? value.maxRisk : 'medium',
    maxEstimatedInputTokens: bounded(value.maxEstimatedInputTokens, 4_096, 2_000_000, 64_000),
    dailyBudgetUsd: money(value.dailyBudgetUsd, value.local === true ? 0 : 0),
    monthlyBudgetUsd: money(value.monthlyBudgetUsd, value.local === true ? 0 : 0),
    model: text(value.model, ''),
    baseUrl: normalizeBaseUrl(value.baseUrl),
    apiKeyEnv: envName(value.apiKeyEnv),
    qualityTier: bounded(value.qualityTier, 1, 100, value.local === true ? 68 : 92),
    contextWindow: bounded(value.contextWindow, 4_096, 2_000_000, 32_768),
    contextReserveRatio: decimal(value.contextReserveRatio, 0.15, 0.5, 0.28),
    notes: text(value.notes, '').slice(0, 1_000)
  };
}

function normalizeCustomProvider(input = {}) {
  const id = text(input.id, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  if (!id || !id.startsWith('custom-')) throw new TypeError('Custom provider id must start with custom-');
  const name = text(input.name, '').slice(0, 120);
  if (!name) throw new TypeError('Custom provider name is required');
  const baseUrl = normalizeBaseUrl(input.baseUrl);
  if (!baseUrl) throw new TypeError('Custom provider baseUrl is required');
  return {
    id,
    name,
    type: 'openai_compatible',
    ...normalizeProviderConfig({ ...input, local: input.local !== false, enabled: input.enabled !== false }),
    baseUrl,
    createdAt: input.createdAt ?? new Date().toISOString()
  };
}

function sanitizeProviderConfig(config) {
  return { ...config, apiKeyConfigured: Boolean(config.apiKeyEnv && process.env[config.apiKeyEnv]), apiKeyEnv: config.apiKeyEnv || null };
}

function normalizeBaseUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    return url.toString().replace(/\/$/, '');
  } catch { return ''; }
}

function envName(value) {
  const name = text(value, '');
  return /^[A-Z][A-Z0-9_]{1,127}$/.test(name) ? name : '';
}

function text(value, fallback) { return typeof value === 'string' ? value.trim() : fallback; }
function bounded(value, min, max, fallback) { const n = Number(value); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback; }
function decimal(value,min,max,fallback) { const n=Number(value); return Number.isFinite(n) ? Math.max(min,Math.min(max,Math.round(n*100)/100)) : fallback; }
function money(value, fallback) { const n = Number(value); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : fallback; }
function unique(value) { return [...new Set((Array.isArray(value) ? value : []).map((item) => String(item).trim()).filter(Boolean))]; }
