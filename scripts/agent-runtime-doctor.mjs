import { publicAgentCatalog } from '../src/agent-runtime/agent-catalog.mjs';
import { createDefaultToolRegistry } from '../src/agent-runtime/tool-registry.mjs';
import { buildSkillGraph } from '../src/agent-runtime/skill-graph.mjs';
import {
  createNativeConnectors,
  publicConnectorStatus
} from '../src/integrations/connector-registry.mjs';
import { ProviderDoctor } from '../src/providers/provider-doctor.mjs';

const nativeConnectors = createNativeConnectors({
  artifactRoot: './platform-data/artifacts/browser'
});

const agents = publicAgentCatalog();
const tools = createDefaultToolRegistry({ nativeConnectors }).list();
const connectorStatus = publicConnectorStatus(nativeConnectors);

const graph = buildSkillGraph({
  courtCase: {
    id: 'doctor-case',
    domain: 'commerce',
    risk: 'medium'
  },
  skillPacks: [],
  integrations: {
    ga4: { configured: false },
    browser: connectorStatus.browser_automation.configured,
    market: true,
    crm: false,
    native: connectorStatus
  }
});

console.log(`PASS Agent Runtime ${agents.length} ajan kataloğu`);
console.log(`PASS Tool Registry ${tools.length} güvenli araç`);
console.log(
  `PASS Skill Graph ${graph.nodes.length} node / ${graph.edges.length} edge`
);
console.log(
  `PASS Human approval gate: ${
    graph.humanApprovalRequired
      ? 'enabled'
      : 'not required for doctor case'
  }`
);

for (const [id, status] of Object.entries(connectorStatus)) {
  console.log(
    `${status.configured ? 'PASS' : 'INFO'} Connector ${id} (${
      status.configured ? 'configured' : 'not configured'
    })`
  );
}

const doctor = new ProviderDoctor({
  timeoutMs: parsePositiveInteger(
    process.env.DEVCOURT_PROVIDER_DOCTOR_TIMEOUT_MS,
    5_000
  )
});

let diagnosis;

try {
  diagnosis = await doctor.diagnoseOllama({
    baseUrl:
      process.env.DEVCOURT_OLLAMA_URL ??
      'http://127.0.0.1:11434',
    configuredModel:
      process.env.DEVCOURT_OLLAMA_MODEL ??
      'qwen3:8b',
    contextWindow:
      process.env.DEVCOURT_OLLAMA_CONTEXT_WINDOW ??
      null,
    smokeTest:
      process.env.DEVCOURT_DOCTOR_SKIP_INFERENCE !== '1'
  });
} catch (error) {
  diagnosis = {
    provider: 'ollama_local',
    status: 'unavailable',
    configuredModel:
      process.env.DEVCOURT_OLLAMA_MODEL ??
      'qwen3:8b',
    modelReady: false,
    inferenceReady: false,
    error: {
      code: 'PROVIDER_CONFIGURATION_INVALID',
      stage: 'provider_preflight',
      message: error?.message ?? String(error),
      retryable: false,
      suggestedAction:
        'Ollama endpoint ve model ayarlarını kontrol edin.'
    }
  };
}

if (diagnosis.status === 'healthy') {
  console.log(
    `PASS Provider ollama_local model=${diagnosis.configuredModel} ` +
    `inference=${diagnosis.inferenceReady ? 'ready' : 'not-tested'} ` +
    `latency=${diagnosis.latencyMs}ms`
  );
} else {
  console.log(
    `WARN Provider ollama_local ` +
    `stage=${diagnosis.error?.stage ?? 'provider_preflight'} ` +
    `code=${diagnosis.error?.code ?? 'UNKNOWN'}`
  );

  console.log(
    `INFO Provider recovery: ${
      diagnosis.error?.suggestedAction ??
      'Provider ayarlarını kontrol edin.'
    }`
  );
}

console.log(`DIAG ${JSON.stringify({
  provider: diagnosis.provider,
  status: diagnosis.status,
  configuredModel: diagnosis.configuredModel,
  availableModels: diagnosis.availableModels ?? [],
  modelReady: diagnosis.modelReady,
  inferenceReady: diagnosis.inferenceReady,
  context: diagnosis.context ?? null,
  latencyMs: diagnosis.latencyMs ?? null,
  error: diagnosis.error ?? null
})}`);

console.log('INFO External tools require explicit runtime opt-in.');
console.log(
  'INFO Delivery is blocked until Court + human approval for protected/high-risk changes.'
);
console.log(
  'INFO Browser Agent requires Playwright package + browser binaries and a host allowlist.'
);

function parsePositiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0
    ? parsed
    : fallback;
}
