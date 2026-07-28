#!/usr/bin/env node
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { spawn } from 'node:child_process';
import { judgeCase } from '../src/court-engine.mjs';
import { evaluateChangeRequest } from '../src/policy-engine.mjs';
import { CaseWorkflow } from '../src/workflow-engine.mjs';
import { formatAuditRun, formatVerdict } from '../src/reporters.mjs';
import { loadProjectConfig } from '../src/project-config.mjs';
import { FileEvidenceLedger } from '../src/evidence-ledger.mjs';
import { JsonRunStore } from '../src/run-store.mjs';
import { runReadOnlyAudit } from '../src/audit-orchestrator.mjs';
import { GitHubRepositoryProvider } from '../src/providers/github-repository-provider.mjs';
import { SkillPackRegistry } from '../src/skill-pack-registry.mjs';
import { discoverAiProviders, publicAiProviderStatus } from '../src/providers/ai-provider-registry.mjs';
import { ProviderSettingsStore, publicProviderSettings } from '../src/providers/provider-settings-store.mjs';
import { N8nWebhookConnector } from '../src/integrations/n8n-webhook-connector.mjs';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const platformHome = path.resolve(process.env.DEVCOURT_HOME ?? path.join(appRoot, 'platform-data'));
const skillRegistry = new SkillPackRegistry({ appRoot, platformHome });
const providerSettingsStore = new ProviderSettingsStore(path.join(platformHome, 'data', 'provider-settings.json'));

const [, , command = 'help', ...args] = process.argv;

try {
  if (command === 'doctor') await doctor();
  else if (command === 'audit') await audit(args);
  else if (command === 'audit:github') await auditGitHub(args);
  else if (command === 'judge') await judge(args);
  else if (command === 'ledger:verify') await verifyLedger(args);
  else if (command === 'serve') await serve(args);
  else if (command === 'skills:list') await listSkills(args);
  else if (command === 'ai:status') await aiStatus();
  else if (command === 'ollama:test') await ollamaTest(args);
  else if (command === 'n8n:test') await n8nTest();
  else if (command === 'demo') await demo();
  else showHelp(command !== 'help');
} catch (error) {
  console.error(`DevCourt error: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exitCode = 1;
}

async function doctor() {
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const skills = await skillRegistry.catalog({ projectRoot: appRoot, enabledSkillIds: [] });
  const checks = [
    ['Node.js >= 22', nodeMajor >= 22, process.versions.node],
    ['Web Crypto', typeof globalThis.crypto?.randomUUID === 'function', typeof globalThis.crypto?.randomUUID],
    ['ES modules', true, 'enabled'],
    ['Skill catalog', skills.length >= 17, `${skills.length} packs`],
    ['Read-only default', true, 'read_only_audit'],
    ['Automatic merge', true, 'disabled by policy']
  ];
  for (const [name, passed, detail] of checks) console.log(`${passed ? 'PASS' : 'FAIL'} ${name} (${detail})`);
  const providerSettings = await providerSettingsStore.read();
  const providers = await discoverAiProviders({ settings: providerSettings }).catch(() => []);
  for (const entry of providers) {
    const status = publicAiProviderStatus(entry);
    const outcome = status.enabled && status.available && status.authenticated ? 'PASS' : 'INFO';
    const policy = status.enabled ? 'enabled' : 'disabled';
    console.log(`${outcome} AI ${status.name} (${policy} · ${status.message || 'durum bilinmiyor'} · inference check: no)`);
  }
  const n8n = new N8nWebhookConnector().status();
  console.log(`${n8n.configured ? 'PASS' : 'INFO'} n8n adapter (${n8n.message})`);
  if (checks.some(([, passed]) => !passed)) process.exitCode = 1;
}

async function audit(args) {
  const target = path.resolve(args[0] ?? '.');
  const outPath = option(args, '--out');
  const projectPath = option(args, '--project');
  const dataDir = path.resolve(option(args, '--data-dir') ?? path.join(target, '.devcourt', 'data'));
  const projectConfig = await loadProjectConfig(target, projectPath);
  const runStore = new JsonRunStore(path.join(dataDir, 'runs.json'));
  const ledger = new FileEvidenceLedger(path.join(dataDir, 'evidence-ledger.jsonl'));
  const skillPacks = await skillRegistry.catalog({ projectRoot: target, enabledSkillIds: projectConfig.enabledSkills });
  const run = await runReadOnlyAudit({ rootPath: target, projectConfig, runStore, ledger, skillPacks });
  console.log(formatAuditRun(run));
  if (outPath) {
    const resolved = path.resolve(outPath);
    await mkdir(path.dirname(resolved), { recursive: true });
    await writeFile(resolved, `${JSON.stringify(run, null, 2)}\n`, 'utf8');
    console.log(`\nSaved: ${resolved}`);
  }
  if (run.verdict.releaseRecommendation === 'blocked') process.exitCode = 2;
}


async function auditGitHub(args) {
  const repository = args[0];
  if (!repository) throw new Error('Usage: devcourt audit:github <owner/repo> [--ref main] [--token-env GITHUB_TOKEN] [--out run.json]');
  const tokenEnv = option(args, '--token-env') ?? 'GITHUB_TOKEN';
  const token = process.env[tokenEnv];
  if (!token) throw new Error(`Required GitHub token environment variable is missing: ${tokenEnv}`);
  const ref = option(args, '--ref') ?? 'main';
  const outPath = option(args, '--out');
  const safeSlug = repository.replace(/[^A-Za-z0-9_.-]+/g, '-');
  const dataDir = path.resolve(option(args, '--data-dir') ?? path.join(process.cwd(), '.devcourt', 'data', 'github', safeSlug));
  const provider = new GitHubRepositoryProvider({ repository, ref, token });
  const snapshot = await provider.checkoutReadOnly();
  try {
    const projectConfig = await loadProjectConfig(snapshot.rootPath);
    const skillPacks = await skillRegistry.catalog({ projectRoot: snapshot.rootPath, enabledSkillIds: projectConfig.enabledSkills });
    const run = await runReadOnlyAudit({
      rootPath: snapshot.rootPath,
      projectConfig,
      skillPacks,
      runStore: new JsonRunStore(path.join(dataDir, 'runs.json')),
      ledger: new FileEvidenceLedger(path.join(dataDir, 'evidence-ledger.jsonl'))
    });
    run.source = { provider: snapshot.provider, repository: snapshot.repository, ref: snapshot.ref, treeSha: snapshot.treeSha, fileCount: snapshot.fileCount };
    console.log(formatAuditRun(run));
    if (outPath) {
      const resolved = path.resolve(outPath);
      await mkdir(path.dirname(resolved), { recursive: true });
      await writeFile(resolved, `${JSON.stringify(run, null, 2)}\n`, 'utf8');
      console.log(`\nSaved: ${resolved}`);
    }
    if (run.verdict.releaseRecommendation === 'blocked') process.exitCode = 2;
  } finally {
    await snapshot.cleanup();
  }
}

async function judge(args) {
  const casePath = args[0];
  if (!casePath) throw new Error('Usage: devcourt judge <case.json> [--policy policy.json]');
  const policyPath = option(args, '--policy') ?? new URL('../config/default-policy.json', import.meta.url);
  const policy = await readJson(policyPath);
  const courtCase = await readJson(path.resolve(casePath));
  console.log(formatVerdict(judgeCase(policy, courtCase)));
}

async function verifyLedger(args) {
  const ledgerPath = args[0];
  if (!ledgerPath) throw new Error('Usage: devcourt ledger:verify <evidence-ledger.jsonl>');
  const result = await new FileEvidenceLedger(ledgerPath).verify();
  console.log(JSON.stringify(result, null, 2));
  if (!result.valid) process.exitCode = 2;
}

async function serve(args) {
  const target = path.resolve(args[0] ?? '.');
  const port = option(args, '--port') ?? process.env.PORT ?? '4173';
  const serverPath = new URL('../scripts/serve-platform.mjs', import.meta.url);
  const child = spawn(process.execPath, [serverPath.pathname], {
    stdio: 'inherit',
    env: { ...process.env, DEVCOURT_TARGET_ROOT: target, PORT: String(port) }
  });
  child.on('exit', (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    else process.exitCode = code ?? 0;
  });
}

async function demo() {
  const root = path.resolve(new URL('../fixtures/commerce-site', import.meta.url).pathname);
  const dataDir = path.resolve(new URL('../.devcourt/data/demo', import.meta.url).pathname);
  const projectConfig = await loadProjectConfig(root);
  const skillPacks = await skillRegistry.catalog({ projectRoot: root, enabledSkillIds: projectConfig.enabledSkills });
  const run = await runReadOnlyAudit({
    rootPath: root,
    projectConfig,
    skillPacks,
    runStore: new JsonRunStore(path.join(dataDir, 'runs.json')),
    ledger: new FileEvidenceLedger(path.join(dataDir, 'evidence-ledger.jsonl'))
  });
  console.log(formatAuditRun(run));

  console.log('\nSample isolated change-court compatibility check (not the repository audit verdict)');
  const policy = await readJson(new URL('../config/cosmoskin-policy.json', import.meta.url));
  const courtCase = await readJson(new URL('../examples/cases/cart-persistence.json', import.meta.url));
  const scope = evaluateChangeRequest(policy, courtCase.changeRequest);
  const workflow = new CaseWorkflow();
  for (const stage of ['scope_approved', 'implementing', 'testing', 'reviewing', 'judging']) workflow.transition(stage, 'demo');
  console.log(`Scope accepted: ${scope.accepted}`);
  console.log(formatVerdict(judgeCase(policy, courtCase)));
}


async function aiStatus() {
  const settings = await providerSettingsStore.read();
  const discovered = await discoverAiProviders({ settings });
  console.log(JSON.stringify({ settings: publicProviderSettings(settings), providers: discovered.map(publicAiProviderStatus), note: 'Status discovery does not invoke model inference. Advisory, fix and explicit model-test actions can consume provider usage.' }, null, 2));
}

async function ollamaTest(args) {
  const settings = await providerSettingsStore.read();
  const discovered = await discoverAiProviders({ settings });
  const entry = discovered.find((item) => item.provider.id === 'ollama_local');
  if (!entry?.status.available) throw new Error(entry?.status.message ?? 'Ollama is not available');
  console.log(JSON.stringify(await entry.provider.testModel(args[0]), null, 2));
}

async function n8nTest() {
  const connector = new N8nWebhookConnector();
  console.log(JSON.stringify(await connector.send('integration.test', { message: 'DevCourt CLI n8n test' }), null, 2));
}

async function listSkills(args) {
  const projectRoot = path.resolve(args[0] ?? '.');
  const config = await loadProjectConfig(projectRoot).catch(() => ({ enabledSkills: [] }));
  const catalog = await skillRegistry.catalog({ projectRoot, enabledSkillIds: config.enabledSkills });
  for (const skill of catalog) {
    console.log(`${skill.enabled ? 'ON ' : 'OFF'} ${skill.id.padEnd(24)} ${skill.displayName} · ${skill.source} · ${skill.modes.join(',')}`);
  }
  console.log(`\n${catalog.length} skill pack(s)`);
}

function option(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
}

async function readJson(filePathOrUrl) {
  const raw = await readFile(filePathOrUrl, 'utf8');
  return JSON.parse(raw);
}

function showHelp(failed) {
  console.log(`DevCourt CLI\n\nCommands:\n  doctor\n  demo\n  audit [repository-path] [--project .devcourt/project.json] [--out run.json] [--data-dir path]\n  audit:github <owner/repo> [--ref main] [--token-env GITHUB_TOKEN] [--out run.json]\n  judge <case.json> [--policy policy.json]\n  ledger:verify <evidence-ledger.jsonl>\n  serve [repository-path] [--port 4173]\n  skills:list [repository-path]
  ai:status
  ollama:test [model]
  n8n:test`);
  if (failed) process.exitCode = 1;
}
