import { spawn } from 'node:child_process';
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const MAX_OUTPUT_BYTES = 8_000_000;
const ADVISORY_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    executiveSummary: { type: 'string' },
    recommendations: { type: 'array', items: { type: 'object', additionalProperties: false, properties: {
      title: { type: 'string' }, domain: { type: 'string' }, classification: { type: 'string' }, why: { type: 'string' },
      impact: { type: 'integer', minimum: 1, maximum: 5 }, effort: { type: 'integer', minimum: 1, maximum: 5 }, confidence: { type: 'integer', minimum: 0, maximum: 100 },
      risk: { type: 'string' }, evidence: { type: 'array', items: { type: 'string' } }, actions: { type: 'array', items: { type: 'string' } },
      successMetrics: { type: 'array', items: { type: 'string' } }, requiresHumanApproval: { type: 'boolean' }
    }, required: ['title','domain','classification','why','impact','effort','confidence','risk','evidence','actions','successMetrics','requiresHumanApproval'] } },
    roadmap: { type: 'array', items: { type: 'object', properties: { horizon: { type: 'string' }, items: { type: 'array', items: { type: 'string' } } }, required: ['horizon','items'] } },
    assumptions: { type: 'array', items: { type: 'string' } }
  }, required: ['executiveSummary','recommendations','roadmap','assumptions']
};

const FIX_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    summary: { type: 'string' }, changedFiles: { type: 'array', items: { type: 'string' } },
    testsRecommended: { type: 'array', items: { type: 'string' } }, risks: { type: 'array', items: { type: 'string' } },
    assumptions: { type: 'array', items: { type: 'string' } }, completionClaim: { type: 'string' }
  }, required: ['summary','changedFiles','testsRecommended','risks','assumptions','completionClaim']
};

export class ClaudeCodeCliProvider {
  constructor({ binary = process.env.DEVCOURT_CLAUDE_BINARY ?? 'claude', model = process.env.DEVCOURT_CLAUDE_MODEL ?? 'sonnet', maxBudgetUsd = Number(process.env.DEVCOURT_CLAUDE_MAX_BUDGET_USD ?? 3), timeoutMs = 15 * 60_000 } = {}) {
    this.id = 'claude_code_cli'; this.name = 'Claude Code CLI'; this.binary = binary; this.model = model;
    this.maxBudgetUsd = Number.isFinite(maxBudgetUsd) ? Math.max(0.1, Math.min(100, maxBudgetUsd)) : 3;
    this.timeoutMs = timeoutMs;
  }

  async status() {
    const version = await runProcess(this.binary, ['--version'], { timeoutMs: 10_000 }).catch((error) => ({ ok: false, error: error.message }));
    if (!version.ok) return { id: this.id, name: this.name, available: false, authenticated: false, version: null, message: version.error ?? 'Claude Code CLI bulunamadı.' };
    const auth = await runProcess(this.binary, ['auth', 'status'], { timeoutMs: 15_000, allowNonZero: true }).catch(() => ({ ok: false, stdout: '' }));
    return {
      id: this.id, name: this.name, available: true, authenticated: auth.exitCode === 0, ready: auth.exitCode === 0, local: false, tokenRequired: true,
      version: firstLine(version.stdout || version.stderr), model: this.model, qualityTier: 94, contextWindow: 200000,
      capabilities: ['advisory','structured_output','tool_calling','controlled_fix'],
      billingMode: process.env.ANTHROPIC_API_KEY ? 'api_key_metered' : 'claude_account_limits',
      inferenceOnlyWhenInvoked: true,
      message: auth.exitCode === 0 ? 'Claude Code hazır. Sağlık kontrolü model çalıştırmaz ve kullanım tüketmez.' : 'Claude Code kurulu; oturum açılması gerekiyor.'
    };
  }

  async advise({ cwd, prompt, systemPrompt, maxTurns = 8, effort = 'high' }) {
    return this.#run({ cwd, prompt, systemPrompt, maxTurns, effort, schema: ADVISORY_SCHEMA, mode: 'advisory' });
  }

  async fix({ cwd, prompt, systemPrompt, maxTurns = 14, effort = 'high' }) {
    return this.#run({ cwd, prompt, systemPrompt, maxTurns, effort, schema: FIX_SCHEMA, mode: 'fix' });
  }

  async #run({ cwd, prompt, systemPrompt, maxTurns, effort, schema, mode }) {
    const workspace = path.resolve(cwd);
    await access(workspace);
    const controlDir = path.join(workspace, '.devcourt-agent');
    await mkdir(controlDir, { recursive: true });
    const systemPath = path.join(controlDir, `system-${randomUUID()}.md`);
    await writeFile(systemPath, systemPrompt, { encoding: 'utf8', mode: 0o600 });
    const tools = mode === 'fix' ? 'Read,Edit,Write,Glob,Grep' : 'Read,Glob,Grep';
    const args = [
      '--safe-mode', '-p', prompt,
      '--output-format', 'json', '--json-schema', JSON.stringify(schema),
      '--permission-mode', 'dontAsk', '--tools', tools,
      '--disallowedTools', 'Bash', '--disallowedTools', 'WebFetch', '--disallowedTools', 'WebSearch', '--disallowedTools', 'mcp__*',
      '--system-prompt-file', systemPath, '--model', this.model, '--effort', effort,
      '--max-turns', String(Math.max(1, Math.min(40, Number(maxTurns) || 8))),
      '--max-budget-usd', String(this.maxBudgetUsd), '--no-session-persistence', '--no-chrome'
    ];
    const result = await runProcess(this.binary, args, { cwd: workspace, timeoutMs: this.timeoutMs });
    const envelope = parseJsonEnvelope(result.stdout);
    const structured = extractStructured(envelope);
    return {
      provider: this.id, model: this.model, mode, durationMs: result.durationMs,
      costUsd: numberOrNull(envelope?.total_cost_usd ?? envelope?.cost_usd),
      turns: numberOrNull(envelope?.num_turns ?? envelope?.turns),
      sessionId: envelope?.session_id ?? null, usage: normalizeClaudeUsage(envelope?.usage ?? envelope?.modelUsage ?? envelope?.model_usage), result: structured, rawResult: envelope?.result ?? null
    };
  }
}

export class ClaudeAgentSdkProvider {
  constructor({ model = process.env.DEVCOURT_CLAUDE_MODEL ?? 'sonnet', maxBudgetUsd = Number(process.env.DEVCOURT_CLAUDE_MAX_BUDGET_USD ?? 3) } = {}) {
    this.id = 'claude_agent_sdk'; this.name = 'Claude Agent SDK'; this.model = model; this.maxBudgetUsd = maxBudgetUsd;
  }

  async status() {
    if (!process.env.ANTHROPIC_API_KEY && !process.env.CLAUDE_CODE_USE_BEDROCK && !process.env.CLAUDE_CODE_USE_VERTEX && !process.env.CLAUDE_CODE_USE_FOUNDRY) {
      return { id: this.id, name: this.name, available: false, authenticated: false, message: 'ANTHROPIC_API_KEY veya desteklenen cloud provider kimliği yapılandırılmadı.' };
    }
    try {
      const module = await import('@anthropic-ai/claude-agent-sdk');
      return { id: this.id, name: this.name, available: Boolean(module.query), authenticated: Boolean(module.query), ready: Boolean(module.query), local: false, tokenRequired: true, model: this.model, qualityTier: 97, contextWindow: 200000, capabilities: ['advisory','structured_output','tool_calling','controlled_fix'], billingMode: process.env.ANTHROPIC_API_KEY ? 'api_key_metered' : 'cloud_provider_metered', inferenceOnlyWhenInvoked: true, message: 'Agent SDK hazır.' };
    } catch {
      return { id: this.id, name: this.name, available: false, authenticated: false, message: 'Opsiyonel @anthropic-ai/claude-agent-sdk paketi kurulu değil.' };
    }
  }

  async advise(input) { return this.#run({ ...input, mode: 'advisory' }); }
  async fix(input) { return this.#run({ ...input, mode: 'fix' }); }

  async #run({ cwd, prompt, systemPrompt, maxTurns = 10, effort = 'high', mode }) {
    const { query } = await import('@anthropic-ai/claude-agent-sdk');
    const allowedTools = mode === 'fix' ? ['Read', 'Edit', 'Write', 'Glob', 'Grep'] : ['Read', 'Glob', 'Grep'];
    let finalMessage = null;
    const started = Date.now();
    for await (const message of query({
      prompt,
      options: {
        cwd: path.resolve(cwd), model: this.model, systemPrompt, allowedTools,
        disallowedTools: ['Bash', 'WebFetch', 'WebSearch', 'mcp__*'], permissionMode: 'dontAsk',
        settingSources: [], skills: [], maxTurns: Math.max(1, Math.min(40, Number(maxTurns) || 10)),
        maxBudgetUsd: this.maxBudgetUsd, effort
      }
    })) {
      if (message?.type === 'result') finalMessage = message;
    }
    if (!finalMessage) throw new Error('Claude Agent SDK did not return a result message');
    return {
      provider: this.id, model: this.model, mode, durationMs: Date.now() - started,
      costUsd: numberOrNull(finalMessage.total_cost_usd), turns: numberOrNull(finalMessage.num_turns),
      sessionId: finalMessage.session_id ?? null, usage: normalizeClaudeUsage(finalMessage.usage ?? finalMessage.modelUsage ?? finalMessage.model_usage),
      result: parseJsonText(finalMessage.structured_output ?? finalMessage.result), rawResult: finalMessage.result ?? null
    };
  }
}

export async function discoverClaudeProviders() {
  const providers = [new ClaudeAgentSdkProvider(), new ClaudeCodeCliProvider()];
  return Promise.all(providers.map(async (provider) => ({ provider, status: await provider.status() })));
}

export async function selectClaudeProvider(preferred = 'auto') {
  const discovered = await discoverClaudeProviders();
  const available = discovered.filter((item) => item.status.available && item.status.authenticated);
  if (preferred !== 'auto') {
    const match = available.find((item) => item.provider.id === preferred);
    if (!match) throw new Error(`Requested AI provider is not ready: ${preferred}`);
    return match.provider;
  }
  const sdk = available.find((item) => item.provider.id === 'claude_agent_sdk');
  return sdk?.provider ?? available[0]?.provider ?? null;
}

export { ADVISORY_SCHEMA, FIX_SCHEMA };

function runProcess(binary, args, { cwd = process.cwd(), timeoutMs = 60_000, allowNonZero = false } = {}) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const child = spawn(binary, args, { cwd, env: { ...process.env, CLAUDE_CODE_SKIP_PROMPT_HISTORY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = ''; let bytes = 0; let killedForSize = false;
    const timer = setTimeout(() => { child.kill('SIGTERM'); setTimeout(() => child.kill('SIGKILL'), 3_000).unref(); }, timeoutMs);
    const collect = (target) => (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_OUTPUT_BYTES) { killedForSize = true; child.kill('SIGTERM'); return; }
      if (target === 'out') stdout += chunk.toString('utf8'); else stderr += chunk.toString('utf8');
    };
    child.stdout.on('data', collect('out')); child.stderr.on('data', collect('err'));
    child.on('error', (error) => { clearTimeout(timer); reject(new Error(`Could not start ${binary}: ${error.message}`)); });
    child.on('close', (exitCode, signal) => {
      clearTimeout(timer);
      const result = { ok: exitCode === 0, exitCode, signal, stdout, stderr, durationMs: Date.now() - started };
      if (killedForSize) return reject(new Error('Claude output exceeded the 8 MB safety limit'));
      if (exitCode !== 0 && !allowNonZero) return reject(new Error(stderr.trim() || stdout.trim() || `Claude exited with code ${exitCode}`));
      resolve(result);
    });
  });
}

function parseJsonEnvelope(output) {
  const text = String(output ?? '').trim();
  if (!text) throw new Error('Claude returned empty output');
  try { return JSON.parse(text); }
  catch {
    const start = text.indexOf('{'); const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
    throw new Error('Claude output was not valid JSON');
  }
}
function extractStructured(envelope) {
  return parseJsonText(envelope?.structured_output ?? envelope?.structuredOutput ?? envelope?.result ?? envelope);
}
function parseJsonText(value) {
  if (value && typeof value === 'object') return value;
  const text = String(value ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(text); } catch { return { text }; }
}
function firstLine(value) { return String(value ?? '').trim().split('\n')[0] || null; }
function numberOrNull(value) { const n = Number(value); return Number.isFinite(n) ? n : null; }

function normalizeClaudeUsage(value={}){const entries=Array.isArray(value)?value:Object.values(value&&typeof value==='object'?value:{});if(Array.isArray(value))return sumUsage(entries);if(value&&typeof value==='object'&&('input_tokens'in value||'output_tokens'in value))return{promptTokens:number(value.input_tokens),outputTokens:number(value.output_tokens),totalTokens:number(value.input_tokens)+number(value.output_tokens)};return sumUsage(entries);}
function sumUsage(entries){return entries.reduce((acc,item)=>{const usage=item?.usage??item??{};acc.promptTokens+=number(usage.input_tokens??usage.prompt_tokens);acc.outputTokens+=number(usage.output_tokens??usage.completion_tokens);acc.totalTokens=acc.promptTokens+acc.outputTokens;return acc;},{promptTokens:0,outputTokens:0,totalTokens:0});}
function number(value){const n=Number(value);return Number.isFinite(n)&&n>=0?n:0;}
