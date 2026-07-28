import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ADVISORY_SCHEMA, FIX_SCHEMA } from './claude-code-provider.mjs';

const DEFAULT_BASE_URL = 'http://127.0.0.1:11434';
const MAX_READ_BYTES = 300_000;
const MAX_WRITE_BYTES = 500_000;
const MAX_TOOL_RESULT_BYTES = 80_000;
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', '.next', '.wrangler', 'platform-data', '.devcourt-agent']);

export class OllamaLocalProvider {
  constructor({
    baseUrl = process.env.DEVCOURT_OLLAMA_BASE_URL ?? DEFAULT_BASE_URL,
    model = process.env.DEVCOURT_OLLAMA_MODEL ?? '',
    timeoutMs = Number(process.env.DEVCOURT_OLLAMA_TIMEOUT_MS ?? 20 * 60_000),
    contextSize = Number(process.env.DEVCOURT_OLLAMA_CONTEXT_SIZE ?? 32768),
    maxToolTurns = Number(process.env.DEVCOURT_OLLAMA_MAX_TOOL_TURNS ?? 18)
  } = {}) {
    this.id = 'ollama_local';
    this.name = 'Ollama Local';
    this.baseUrl = String(baseUrl).replace(/\/$/, '');
    this.configuredModel = model;
    this.timeoutMs = Number.isFinite(timeoutMs) ? Math.max(30_000, timeoutMs) : 20 * 60_000;
    this.contextSize = Number.isFinite(contextSize) ? Math.max(4096, Math.min(262144, contextSize)) : 32768;
    this.maxToolTurns = Number.isFinite(maxToolTurns) ? Math.max(1, Math.min(40, maxToolTurns)) : 18;
  }

  async status() {
    const started = Date.now();
    try {
      const [version, tags] = await Promise.all([
        this.#request('/api/version', { method: 'GET', timeoutMs: 4_000 }).catch(() => null),
        this.#request('/api/tags', { method: 'GET', timeoutMs: 5_000 })
      ]);
      const models = normalizeModels(tags?.models);
      const selected = this.#selectModel(models);
      const details = selected ? await this.#request('/api/show', { method: 'POST', body: { model: selected.name }, timeoutMs: 5_000 }).catch(() => null) : null;
      const modelContextWindow = detectModelContextWindow(details?.model_info);
      const effectiveContextWindow = modelContextWindow ? Math.min(modelContextWindow, this.contextSize) : this.contextSize;
      return {
        id: this.id,
        name: this.name,
        available: true,
        authenticated: true,
        ready: Boolean(selected),
        local: true,
        tokenRequired: false,
        version: version?.version ?? null,
        model: selected?.name ?? (this.configuredModel || null),
        models,
        latencyMs: Date.now() - started,
        qualityTier: modelQuality(selected?.name), contextWindow: effectiveContextWindow, modelContextWindow, configuredContextWindow: this.contextSize,
        capabilities: ['advisory', 'structured_output', 'tool_calling', 'controlled_fix'],
        message: selected
          ? `Ollama hazır · ${selected.name}`
          : 'Ollama çalışıyor ancak yerel model bulunamadı. Önce bir model indirin.'
      };
    } catch (error) {
      return {
        id: this.id,
        name: this.name,
        available: false,
        authenticated: false,
        ready: false,
        local: true,
        tokenRequired: false,
        version: null,
        model: this.configuredModel || null,
        models: [],
        capabilities: [],
        message: `Ollama bağlantısı kurulamadı: ${error.message}`
      };
    }
  }

  async advise({ cwd, prompt, systemPrompt, maxTurns = 8, effort = 'high' }) {
    const model = await this.#requireModel();
    const started = Date.now();
    const response = await this.#chat({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `${prompt}\n\nYanıtını yalnızca verilen JSON şemasına uygun üret.` }
      ],
      format: ADVISORY_SCHEMA,
      think: effort === 'high' || effort === 'medium',
      options: { temperature: 0.1, num_ctx: this.contextSize },
      stream: false
    });
    const result = parseJson(response?.message?.content);
    return providerEnvelope(this, model, 'advisory', response, result, started, { turns: Math.max(1, Number(maxTurns) || 1) });
  }

  async fix({ cwd, prompt, systemPrompt, maxTurns = 14, effort = 'high', onEvent = null }) {
    const root = path.resolve(cwd);
    const model = await this.#requireModel();
    const started = Date.now();
    const tools = buildTools();
    const messages = [
      {
        role: 'system',
        content: `${systemPrompt}\n\nYou are in a bounded tool loop. Use the repository tools to inspect and edit only files inside the current workspace. Prefer replace_in_file for existing files. Never request shell, network, secrets or parent-directory access. When implementation is complete, stop calling tools.`
      },
      { role: 'user', content: prompt }
    ];
    const toolAudit = [];
    let lastResponse = null;
    const turnLimit = Math.min(this.maxToolTurns, Math.max(1, Number(maxTurns) || 14));

    for (let turn = 1; turn <= turnLimit; turn += 1) {
      lastResponse = await this.#chat({
        model,
        messages,
        tools,
        think: effort === 'high' || effort === 'medium',
        options: { temperature: 0.05, num_ctx: this.contextSize },
        stream: false
      });
      const assistant = normalizeAssistantMessage(lastResponse?.message);
      messages.push(assistant);
      const calls = assistant.tool_calls ?? [];
      if (!calls.length) break;

      for (const call of calls.slice(0, 8)) {
        const name = call?.function?.name;
        const args = normalizeArguments(call?.function?.arguments);
        const toolStarted = Date.now();
        let result;
        try {
          await onEvent?.({ type: 'tool_call', turn, name, args: redactLargeArgs(name, args) });
          result = await executeTool(root, name, args);
          toolAudit.push({ turn, name, args: redactLargeArgs(name, args), ok: true, durationMs: Date.now() - toolStarted });
          await onEvent?.({ type: 'tool_result', turn, name, ok: true, durationMs: Date.now() - toolStarted });
        } catch (error) {
          result = { ok: false, error: error.message };
          toolAudit.push({ turn, name, args: redactLargeArgs(name, args), ok: false, error: error.message, durationMs: Date.now() - toolStarted });
          await onEvent?.({ type: 'tool_result', turn, name, ok: false, error: error.message, durationMs: Date.now() - toolStarted });
        }
        messages.push({ role: 'tool', tool_name: name, content: truncate(JSON.stringify(result), MAX_TOOL_RESULT_BYTES) });
      }
    }

    const summaryResponse = await this.#chat({
      model,
      messages: [
        ...messages,
        {
          role: 'user',
          content: 'Araç kullanımını bitir. Yaptığın değişiklikleri abartmadan özetle ve yalnızca verilen JSON şemasına uygun yanıt ver. Testlerin geçtiğini iddia etme; DevCourt testleri ayrıca çalıştıracaktır.'
        }
      ],
      format: FIX_SCHEMA,
      think: false,
      options: { temperature: 0, num_ctx: this.contextSize },
      stream: false
    });
    const result = parseJson(summaryResponse?.message?.content);
    return providerEnvelope(this, model, 'fix', summaryResponse, { ...result, toolAudit }, started, { turns: toolAudit.length ? Math.max(...toolAudit.map((item) => item.turn)) : 1 });
  }

  async listModels() {
    const tags = await this.#request('/api/tags', { method: 'GET', timeoutMs: 5_000 });
    return normalizeModels(tags?.models);
  }

  async testModel(modelName = undefined) {
    const model = modelName || (await this.#requireModel());
    const started = Date.now();
    const response = await this.#chat({
      model,
      messages: [{ role: 'user', content: 'Yalnızca DEVCOURT_OLLAMA_OK yaz.' }],
      options: { temperature: 0, num_ctx: Math.min(this.contextSize, 8192) },
      stream: false
    });
    return {
      ok: String(response?.message?.content ?? '').includes('DEVCOURT_OLLAMA_OK'),
      model,
      durationMs: Date.now() - started,
      response: String(response?.message?.content ?? '').trim().slice(0, 200)
    };
  }

  async #requireModel() {
    const models = await this.listModels();
    const selected = this.#selectModel(models);
    if (!selected) throw new Error('Ollama çalışıyor ancak kullanılabilir model bulunamadı');
    return selected.name;
  }

  #selectModel(models) {
    if (this.configuredModel) {
      return models.find((item) => item.name === this.configuredModel || item.model === this.configuredModel) ?? null;
    }
    const priorities = ['qwen3-coder-next', 'qwen3-coder', 'qwen3:30b', 'qwen3:14b', 'qwen3:8b', 'qwen3'];
    for (const preferred of priorities) {
      const match = models.find((item) => item.name === preferred || item.name.startsWith(`${preferred}:`) || item.model === preferred);
      if (match) return match;
    }
    return models[0] ?? null;
  }

  async #chat(payload) {
    return this.#request('/api/chat', {
      method: 'POST',
      body: payload,
      timeoutMs: this.timeoutMs
    });
  }

  async #request(endpoint, { method = 'GET', body = undefined, timeoutMs = this.timeoutMs } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        method,
        headers: body === undefined ? undefined : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal
      });
      const text = await response.text();
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${truncate(text, 500)}`);
      return text ? JSON.parse(text) : {};
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error(`Ollama request timed out after ${timeoutMs} ms`);
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}

function buildTools() {
  return [
    tool('list_files', 'List safe repository files under a relative directory.', {
      type: 'object', additionalProperties: false,
      properties: { directory: { type: 'string' }, maxDepth: { type: 'integer', minimum: 1, maximum: 8 }, limit: { type: 'integer', minimum: 1, maximum: 500 } }
    }),
    tool('read_file', 'Read a UTF-8 text file or a bounded line range.', {
      type: 'object', additionalProperties: false, required: ['path'],
      properties: { path: { type: 'string' }, startLine: { type: 'integer', minimum: 1 }, endLine: { type: 'integer', minimum: 1 } }
    }),
    tool('search_text', 'Search text in safe repository files.', {
      type: 'object', additionalProperties: false, required: ['query'],
      properties: { query: { type: 'string' }, directory: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 200 } }
    }),
    tool('replace_in_file', 'Replace an exact text fragment in an existing file. Use expectedReplacements to prevent ambiguous changes.', {
      type: 'object', additionalProperties: false, required: ['path', 'oldText', 'newText'],
      properties: {
        path: { type: 'string' }, oldText: { type: 'string' }, newText: { type: 'string' }, expectedReplacements: { type: 'integer', minimum: 1, maximum: 20 }
      }
    }),
    tool('write_file', 'Create a new UTF-8 text file, or fully replace an existing small text file when necessary.', {
      type: 'object', additionalProperties: false, required: ['path', 'content'],
      properties: { path: { type: 'string' }, content: { type: 'string' }, overwrite: { type: 'boolean' } }
    })
  ];
}

function tool(name, description, parameters) {
  return { type: 'function', function: { name, description, parameters } };
}

async function executeTool(root, name, args) {
  if (name === 'list_files') return listFiles(root, args);
  if (name === 'read_file') return readTextFile(root, args);
  if (name === 'search_text') return searchText(root, args);
  if (name === 'replace_in_file') return replaceInFile(root, args);
  if (name === 'write_file') return writeTextFile(root, args);
  throw new Error(`Unsupported tool: ${name}`);
}

async function listFiles(root, { directory = '.', maxDepth = 4, limit = 200 } = {}) {
  const start = safePath(root, directory || '.');
  const info = await stat(start);
  if (!info.isDirectory()) throw new Error('directory is not a folder');
  const files = [];
  await walk(root, start, 0, Math.max(1, Math.min(8, Number(maxDepth) || 4)), files, Math.max(1, Math.min(500, Number(limit) || 200)));
  return { ok: true, files };
}

async function walk(root, directory, depth, maxDepth, result, limit) {
  if (result.length >= limit || depth > maxDepth) return;
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (result.length >= limit) break;
    if (SKIP_DIRS.has(entry.name) || isSensitiveName(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    const relative = path.relative(root, absolute).replaceAll('\\', '/');
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (depth < maxDepth) await walk(root, absolute, depth + 1, maxDepth, result, limit);
      continue;
    }
    if (!entry.isFile()) continue;
    const info = await stat(absolute);
    result.push({ path: relative, size: info.size });
  }
}

async function readTextFile(root, { path: filePath, startLine = 1, endLine = undefined }) {
  const absolute = safePath(root, filePath);
  const info = await stat(absolute);
  if (!info.isFile()) throw new Error('path is not a file');
  if (info.size > MAX_READ_BYTES) throw new Error(`file exceeds read limit (${MAX_READ_BYTES} bytes)`);
  const text = await readFile(absolute, 'utf8');
  const lines = text.split('\n');
  const start = Math.max(1, Number(startLine) || 1);
  const end = Math.min(lines.length, Number(endLine) || Math.min(lines.length, start + 399));
  return { ok: true, path: normalizeRelative(filePath), startLine: start, endLine: end, totalLines: lines.length, content: lines.slice(start - 1, end).join('\n') };
}

async function searchText(root, { query, directory = '.', limit = 100 }) {
  const needle = String(query ?? '');
  if (!needle || needle.length > 500) throw new Error('query must contain 1-500 characters');
  const listed = await listFiles(root, { directory, maxDepth: 8, limit: 500 });
  const results = [];
  for (const file of listed.files) {
    if (results.length >= limit || file.size > MAX_READ_BYTES || !looksText(file.path)) continue;
    let text;
    try { text = await readFile(safePath(root, file.path), 'utf8'); } catch { continue; }
    const lines = text.split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      if (lines[index].includes(needle)) {
        results.push({ path: file.path, line: index + 1, preview: lines[index].trim().slice(0, 500) });
        if (results.length >= limit) break;
      }
    }
  }
  return { ok: true, query: needle, results };
}

async function replaceInFile(root, { path: filePath, oldText, newText, expectedReplacements = 1 }) {
  const absolute = safePath(root, filePath);
  const info = await stat(absolute);
  if (!info.isFile()) throw new Error('path is not a file');
  if (info.size > MAX_WRITE_BYTES) throw new Error(`file exceeds write limit (${MAX_WRITE_BYTES} bytes)`);
  const before = await readFile(absolute, 'utf8');
  const oldValue = String(oldText ?? '');
  const newValue = String(newText ?? '');
  if (!oldValue) throw new Error('oldText cannot be empty');
  const count = countOccurrences(before, oldValue);
  const expected = Math.max(1, Math.min(20, Number(expectedReplacements) || 1));
  if (count !== expected) throw new Error(`expected ${expected} replacement(s), found ${count}`);
  const after = before.split(oldValue).join(newValue);
  if (Buffer.byteLength(after, 'utf8') > MAX_WRITE_BYTES) throw new Error('result exceeds write limit');
  await writeFile(absolute, after, 'utf8');
  return { ok: true, path: normalizeRelative(filePath), replacements: count, bytesBefore: Buffer.byteLength(before), bytesAfter: Buffer.byteLength(after) };
}

async function writeTextFile(root, { path: filePath, content, overwrite = false }) {
  const absolute = safePath(root, filePath);
  const value = String(content ?? '');
  if (Buffer.byteLength(value, 'utf8') > MAX_WRITE_BYTES) throw new Error(`content exceeds write limit (${MAX_WRITE_BYTES} bytes)`);
  let exists = false;
  try { exists = (await stat(absolute)).isFile(); } catch {}
  if (exists && overwrite !== true) throw new Error('file exists; use replace_in_file or set overwrite=true');
  await writeFile(absolute, value, { encoding: 'utf8', flag: overwrite ? 'w' : 'wx' });
  return { ok: true, path: normalizeRelative(filePath), created: !exists, overwritten: exists, bytes: Buffer.byteLength(value) };
}

function safePath(root, relativePath) {
  const normalized = normalizeRelative(relativePath);
  if (!normalized || normalized === '.') return root;
  const parts = normalized.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || SKIP_DIRS.has(part) || isSensitiveName(part))) throw new Error('path is not allowed');
  const absolute = path.resolve(root, ...parts);
  if (absolute !== root && !absolute.startsWith(`${root}${path.sep}`)) throw new Error('path escapes workspace');
  return absolute;
}

function normalizeRelative(value) {
  return String(value ?? '.').trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/^\/+/, '') || '.';
}

function isSensitiveName(name) {
  return /^\.env(?:\.|$)/i.test(name) || /\.(?:pem|key|p12|pfx)$/i.test(name) || name === '.devcourt-sandbox.json';
}

function looksText(file) {
  return !/\.(?:png|jpe?g|gif|webp|avif|ico|pdf|zip|gz|tar|woff2?|ttf|otf|mp4|mov|mp3|wav|wasm|sqlite|db)$/i.test(file);
}

function normalizeModels(models) {
  return (Array.isArray(models) ? models : []).map((item) => ({
    name: String(item?.name ?? item?.model ?? ''),
    model: String(item?.model ?? item?.name ?? ''),
    size: Number(item?.size ?? 0),
    modifiedAt: item?.modified_at ?? null,
    parameterSize: item?.details?.parameter_size ?? null,
    quantization: item?.details?.quantization_level ?? null,
    family: item?.details?.family ?? null
  })).filter((item) => item.name);
}

function normalizeAssistantMessage(message) {
  return {
    role: 'assistant',
    content: String(message?.content ?? ''),
    ...(message?.thinking ? { thinking: String(message.thinking) } : {}),
    ...(Array.isArray(message?.tool_calls) && message.tool_calls.length ? { tool_calls: message.tool_calls } : {})
  };
}

function normalizeArguments(value) {
  if (value && typeof value === 'object') return value;
  try { return JSON.parse(String(value ?? '{}')); } catch { return {}; }
}

function parseJson(value) {
  const text = String(value ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  if (!text) throw new Error('Ollama returned empty structured output');
  try { return JSON.parse(text); }
  catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
    throw new Error('Ollama output was not valid JSON');
  }
}

function providerEnvelope(provider, model, mode, response, result, started, { turns }) {
  const durationNs = Number(response?.total_duration ?? 0);
  return {
    provider: provider.id,
    model,
    mode,
    durationMs: durationNs > 0 ? Math.round(durationNs / 1_000_000) : Date.now() - started,
    costUsd: 0,
    turns,
    sessionId: null,
    usage: {
      promptTokens: Number(response?.prompt_eval_count ?? 0),
      outputTokens: Number(response?.eval_count ?? 0),
      loadDurationMs: Math.round(Number(response?.load_duration ?? 0) / 1_000_000),
      evalDurationMs: Math.round(Number(response?.eval_duration ?? 0) / 1_000_000)
    },
    result,
    rawResult: String(response?.message?.content ?? '').slice(0, 20_000)
  };
}

function countOccurrences(text, needle) {
  let count = 0;
  let index = 0;
  while ((index = text.indexOf(needle, index)) !== -1) {
    count += 1;
    index += needle.length;
  }
  return count;
}

function redactLargeArgs(name, args) {
  if (name === 'write_file') return { ...args, content: `[${Buffer.byteLength(String(args?.content ?? ''))} bytes]` };
  if (name === 'replace_in_file') return {
    ...args,
    oldText: `[${Buffer.byteLength(String(args?.oldText ?? ''))} bytes]`,
    newText: `[${Buffer.byteLength(String(args?.newText ?? ''))} bytes]`
  };
  return args;
}

function truncate(value, limit) {
  const text = String(value ?? '');
  return text.length > limit ? `${text.slice(0, limit)}\n[truncated]` : text;
}

function detectModelContextWindow(modelInfo){
  if(!modelInfo||typeof modelInfo!=='object')return null;
  const values=Object.entries(modelInfo).filter(([key,value])=>/context_length$/i.test(key)&&Number.isFinite(Number(value))).map(([,value])=>Number(value));
  return values.length?Math.max(...values):null;
}

function modelQuality(name){const value=String(name??'').toLowerCase();if(value.includes('coder')&&/(30b|32b|35b|70b)/.test(value))return 86;if(value.includes('coder'))return 78;if(/(30b|32b|35b|70b)/.test(value))return 80;if(/(14b|13b)/.test(value))return 74;return 68;}
