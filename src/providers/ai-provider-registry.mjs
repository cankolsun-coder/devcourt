import { discoverClaudeProviders } from './claude-code-provider.mjs';
import { OllamaLocalProvider } from './ollama-local-provider.mjs';
import { OpenAiCompatibleLocalProvider } from './openai-compatible-local-provider.mjs';
import { BUILTIN_PROVIDER_DEFAULTS } from './provider-settings-store.mjs';
import { buildTaskProfile, routeAiTask } from './ai-task-router.mjs';

const LOCAL_DEFINITIONS = Object.freeze({
  lm_studio_local: { name: 'LM Studio Local', baseUrl: 'http://127.0.0.1:1234/v1', qualityTier: 72 },
  jan_local: { name: 'Jan Local', baseUrl: 'http://127.0.0.1:1337/v1', qualityTier: 68 },
  llama_cpp_local: { name: 'llama.cpp Server', baseUrl: 'http://127.0.0.1:8080/v1', qualityTier: 66 },
  localai_local: { name: 'LocalAI', baseUrl: 'http://127.0.0.1:8080/v1', qualityTier: 74 }
});

export async function discoverAiProviders({ includeUnavailable = true, settings = null } = {}) {
  const state = normalizeSettings(settings);
  const providers = [];

  const ollamaConfig = state.providers.ollama_local;
  const ollama = new OllamaLocalProvider({
    baseUrl: ollamaConfig.baseUrl || process.env.DEVCOURT_OLLAMA_BASE_URL,
    model: ollamaConfig.model || process.env.DEVCOURT_OLLAMA_MODEL,
    contextSize: ollamaConfig.contextWindow
  });
  providers.push({ provider: ollama, config: ollamaConfig });

  for (const [id, definition] of Object.entries(LOCAL_DEFINITIONS)) {
    const config = state.providers[id];
    const apiKey = config.apiKeyEnv ? process.env[config.apiKeyEnv] ?? '' : '';
    providers.push({
      provider: new OpenAiCompatibleLocalProvider({
        id,
        name: definition.name,
        baseUrl: config.baseUrl || definition.baseUrl,
        model: config.model,
        apiKey,
        tokenRequired: false,
        contextWindow: config.contextWindow,
        qualityTier: config.qualityTier || definition.qualityTier
      }),
      config
    });
  }

  for (const custom of state.customProviders) {
    providers.push({
      provider: new OpenAiCompatibleLocalProvider({
        id: custom.id,
        name: custom.name,
        baseUrl: custom.baseUrl,
        model: custom.model,
        apiKey: custom.apiKeyEnv ? process.env[custom.apiKeyEnv] ?? '' : '',
        tokenRequired: false,
        contextWindow: custom.contextWindow,
        qualityTier: custom.qualityTier
      }),
      config: custom
    });
  }

  const claude = await discoverClaudeProviders();
  for (const entry of claude) providers.push({ ...entry, config: state.providers[entry.provider.id] });

  const entries = await Promise.all(providers.map(async (item) => {
    const status = item.status ?? await item.provider.status();
    return {
      provider: item.provider,
      config: item.config,
      status: {
        ...status,
        id: status.id ?? item.provider.id,
        name: status.name ?? item.provider.name,
        enabled: item.config?.enabled === true,
        qualityTier: status.qualityTier ?? item.config?.qualityTier ?? (status.local ? 68 : 92),
        contextWindow: status.contextWindow ?? item.config?.contextWindow ?? 32_768
      }
    };
  }));
  return includeUnavailable ? entries : entries.filter((item) => isReady(item.status) && item.config?.enabled === true);
}

export async function routeAiProvider(preferred = 'auto', {
  mode = 'advisory',
  task = {},
  settings = null,
  usageSummary = null,
  entries = null
} = {}) {
  const state = normalizeSettings(settings);
  const discovered = entries ?? await discoverAiProviders({ settings: state });
  return routeAiTask({
    task: { ...task, mode },
    entries: discovered,
    settings: state,
    usageSummary,
    preferred
  });
}

export async function selectAiProvider(preferred = 'auto', options = {}) {
  const decision = await routeAiProvider(preferred, options);
  if (!decision.provider && preferred !== 'auto') throw new Error(`Requested AI provider is not ready for ${options.mode ?? 'advisory'}: ${preferred}`);
  if (decision.provider) decision.provider.routingDecision = decision;
  return decision.provider;
}

export function publicAiProviderStatus(entry) {
  const status = entry?.status ?? {};
  const config = entry?.config ?? {};
  return {
    id: status.id ?? entry?.provider?.id ?? 'unknown',
    name: status.name ?? entry?.provider?.name ?? 'Unknown provider',
    enabled: config.enabled === true || status.enabled === true,
    available: status.available === true,
    authenticated: status.authenticated === true,
    ready: status.ready === undefined ? status.available === true && status.authenticated === true : status.ready === true,
    local: status.local === true,
    tokenRequired: status.tokenRequired !== false,
    version: status.version ?? null,
    model: status.model ?? config.model ?? null,
    models: Array.isArray(status.models) ? status.models : [],
    latencyMs: Number.isFinite(status.latencyMs) ? status.latencyMs : null,
    qualityTier: Number(status.qualityTier ?? config.qualityTier ?? 0) || null,
    contextWindow: Number(status.contextWindow ?? config.contextWindow ?? 0) || null,
    modelContextWindow: Number(status.modelContextWindow ?? 0) || null,
    configuredContextWindow: Number(status.configuredContextWindow ?? config.contextWindow ?? 0) || null,
    capabilities: Array.isArray(status.capabilities) ? status.capabilities : inferCapabilities(status),
    allowModes: Array.isArray(config.allowModes) ? config.allowModes : [],
    maxRisk: config.maxRisk ?? null,
    dailyBudgetUsd: Number(config.dailyBudgetUsd ?? 0),
    monthlyBudgetUsd: Number(config.monthlyBudgetUsd ?? 0),
    baseUrl: config.baseUrl || null,
    apiKeyEnv: config.apiKeyEnv || null,
    message: String(status.message ?? ''),
    billingMode: status.billingMode ?? inferBillingMode(status.id ?? entry?.provider?.id, status.local),
    inferenceOnlyWhenInvoked: status.inferenceOnlyWhenInvoked !== false,
    statusChecksConsumeInference: false
  };
}

export function buildPublicTaskProfile(input) { return buildTaskProfile(input); }

function normalizeSettings(settings) {
  if (settings?.providers) return settings;
  return {
    routing: {
      strategy: process.env.DEVCOURT_AI_ROUTING ?? 'balanced',
      fallbackEnabled: true,
      cloudFallbackEnabled: false,
      defaultAdvisoryProvider: 'auto',
      defaultFixProvider: 'auto',
      maxConcurrentAiJobs: 1,
      preferLocalForSensitiveCode: true,
      requireManualCloudEnable: true
    },
    providers: structuredClone(BUILTIN_PROVIDER_DEFAULTS),
    customProviders: []
  };
}

function isReady(status) {
  return status?.available === true && status?.authenticated === true && status?.ready !== false;
}

function inferBillingMode(id, local) {
  if (local) return 'local_zero_marginal_cost';
  if (id === 'claude_code_cli') return process.env.ANTHROPIC_API_KEY ? 'api_key_metered' : 'claude_account_limits';
  if (id === 'claude_agent_sdk') return process.env.ANTHROPIC_API_KEY ? 'api_key_metered' : 'cloud_provider_metered';
  return 'unknown';
}

function inferCapabilities(status) {
  if (status?.available !== true) return [];
  return ['advisory', 'controlled_fix'];
}
