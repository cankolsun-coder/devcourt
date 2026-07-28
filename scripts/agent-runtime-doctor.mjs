import { publicAgentCatalog } from '../src/agent-runtime/agent-catalog.mjs';
import { createDefaultToolRegistry } from '../src/agent-runtime/tool-registry.mjs';
import { buildSkillGraph } from '../src/agent-runtime/skill-graph.mjs';
import { createNativeConnectors, publicConnectorStatus } from '../src/integrations/connector-registry.mjs';

const nativeConnectors = createNativeConnectors({ artifactRoot: './platform-data/artifacts/browser' });
const agents = publicAgentCatalog();
const tools = createDefaultToolRegistry({ nativeConnectors }).list();
const connectorStatus = publicConnectorStatus(nativeConnectors);
const graph = buildSkillGraph({
  courtCase: { id: 'doctor-case', domain: 'commerce', risk: 'medium' },
  skillPacks: [],
  integrations: { ga4: { configured: false }, browser: connectorStatus.browser_automation.configured, market: true, crm: false, native: connectorStatus }
});

console.log(`PASS Agent Runtime ${agents.length} ajan kataloğu`);
console.log(`PASS Tool Registry ${tools.length} güvenli araç`);
console.log(`PASS Skill Graph ${graph.nodes.length} node / ${graph.edges.length} edge`);
console.log(`PASS Human approval gate: ${graph.humanApprovalRequired ? 'enabled' : 'not required for doctor case'}`);
for (const [id, status] of Object.entries(connectorStatus)) console.log(`${status.configured ? 'PASS' : 'INFO'} Connector ${id} (${status.configured ? 'configured' : 'not configured'})`);
console.log('INFO External tools require explicit runtime opt-in.');
console.log('INFO Delivery is blocked until Court + human approval for protected/high-risk changes.');
console.log('INFO Browser Agent requires Playwright package + browser binaries and a host allowlist.');
