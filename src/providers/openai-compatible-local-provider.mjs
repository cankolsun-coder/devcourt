import path from 'node:path';
import { ADVISORY_SCHEMA, FIX_SCHEMA } from './claude-code-provider.mjs';
import {
  buildRepositoryTools,
  executeRepositoryTool,
  normalizeToolArguments,
  redactToolArguments,
  truncateToolResult
} from './bounded-repository-tools.mjs';

const DEFAULT_TIMEOUT_MS = 20 * 60_000;

export class OpenAiCompatibleLocalProvider {
  constructor({
    id,
    name,
    baseUrl,
    model = '',
    apiKey = '',
    tokenRequired = false,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    contextWindow = 32_768,
    maxToolTurns = 18,
    qualityTier = 68,
    capabilities = ['advisory', 'structured_output', 'tool_calling', 'controlled_fix']
  }) {
    this.id = id;
    this.name = name;
    this.baseUrl = String(baseUrl ?? '').replace(/\/$/, '');
    this.configuredModel = model;
    this.apiKey = apiKey;
    this.tokenRequired = tokenRequired;
    this.timeoutMs = clamp(timeoutMs, 30_000, 60 * 60_000, DEFAULT_TIMEOUT_MS);
    this.contextWindow = clamp(contextWindow, 4_096, 2_000_000, 32_768);
    this.maxToolTurns = clamp(maxToolTurns, 1, 40, 18);
    this.qualityTier = clamp(qualityTier, 1, 100, 68);
    this.capabilities = capabilities;
  }

  async status() {
    const started = Date.now();
    try {
      const payload = await this.#request('/models', { method: 'GET', timeoutMs: 5_000 });
      const models = normalizeModels(payload?.data ?? payload?.models);
      const selected = this.#selectModel(models);
      return {
        id: this.id,
        name: this.name,
        available: true,
        authenticated: !this.tokenRequired || Boolean(this.apiKey),
        ready: Boolean(selected) && (!this.tokenRequired || Boolean(this.apiKey)),
        local: true,
        tokenRequired: this.tokenRequired,
        version: null,
        model: selected?.name ?? (this.configuredModel || null),
        models,
        latencyMs: Date.now() - started,
        qualityTier: this.qualityTier,
        contextWindow: this.contextWindow,
        capabilities: this.capabilities,
        message: selected
          ? `${this.name} hazır · ${selected.name}`
          : `${this.name} çalışıyor ancak kullanılabilir model bulunamadı.`
      };
    } catch (error) {
      return {
        id: this.id,
        name: this.name,
        available: false,
        authenticated: !this.tokenRequired || Boolean(this.apiKey),
        ready: false,
        local: true,
        tokenRequired: this.tokenRequired,
        version: null,
        model: this.configuredModel || null,
        models: [],
        latencyMs: Date.now() - started,
        qualityTier: this.qualityTier,
        contextWindow: this.contextWindow,
        capabilities: [],
        message: `${this.name} bağlantısı kurulamadı: ${error.message}`
      };
    }
  }

  async listModels() {
    const payload = await this.#request('/models', { method: 'GET', timeoutMs: 5_000 });
    return normalizeModels(payload?.data ?? payload?.models);
  }

  async testModel(modelName = undefined) {
    const model = modelName || await this.#requireModel();
    const started = Date.now();
    const response = await this.#chat({
      model,
      messages: [{ role: 'user', content: 'Yalnızca DEVCOURT_LOCAL_PROVIDER_OK yaz.' }],
      temperature: 0,
      max_tokens: 64,
      stream: false
    });
    const content = messageContent(response);
    return {
      ok: content.includes('DEVCOURT_LOCAL_PROVIDER_OK'),
      provider: this.id,
      model,
      durationMs: Date.now() - started,
      response: content.slice(0, 200),
      usage: normalizeUsage(response?.usage)
    };
  }

  async advise({ cwd, prompt, systemPrompt, maxTurns = 8 }) {
    void cwd;
    const model = await this.#requireModel();
    const started = Date.now();
    const response = await this.#structuredChat({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `${prompt}\n\nYanıtını yalnızca verilen JSON şemasına uygun üret.` }
      ],
      schema: ADVISORY_SCHEMA,
      temperature: 0.1
    });
    return envelope(this, model, 'advisory', response, parseJson(messageContent(response)), started, { turns: Math.max(1, Number(maxTurns) || 1) });
  }

  async fix({ cwd, prompt, systemPrompt, maxTurns = 14, onEvent = null }) {
    const root = path.resolve(cwd);
    const model = await this.#requireModel();
    const started = Date.now();
    const tools = buildRepositoryTools();
    const messages = [
      {
        role: 'system',
        content: `${systemPrompt}\n\nYou are in a bounded repository tool loop. Inspect and edit only files inside the current workspace. Never request shell, network, secrets or parent-directory access. Prefer exact replacement over full-file overwrite. Stop calling tools when implementation is complete.`
      },
      { role: 'user', content: prompt }
    ];
    const toolAudit = [];
    let aggregateUsage = emptyUsage();
    const turnLimit = Math.min(this.maxToolTurns, Math.max(1, Number(maxTurns) || 14));

    for (let turn = 1; turn <= turnLimit; turn += 1) {
      const response = await this.#chat({ model, messages, tools, tool_choice: 'auto', temperature: 0.05, stream: false });
      aggregateUsage = addUsage(aggregateUsage, normalizeUsage(response?.usage));
      const assistant = normalizeAssistant(response);
      messages.push(assistant);
      const calls = assistant.tool_calls ?? [];
      if (!calls.length) break;
      for (const call of calls.slice(0, 8)) {
        const name = call?.function?.name;
        const args = normalizeToolArguments(call?.function?.arguments);
        const toolStarted = Date.now();
        let result;
        try {
          await onEvent?.({ type: 'tool_call', turn, name, args: redactToolArguments(name, args) });
          result = await executeRepositoryTool(root, name, args);
          toolAudit.push({ turn, name, args: redactToolArguments(name, args), ok: true, durationMs: Date.now() - toolStarted });
          await onEvent?.({ type: 'tool_result', turn, name, ok: true, durationMs: Date.now() - toolStarted });
        } catch (error) {
          result = { ok: false, error: error.message };
          toolAudit.push({ turn, name, args: redactToolArguments(name, args), ok: false, error: error.message, durationMs: Date.now() - toolStarted });
          await onEvent?.({ type: 'tool_result', turn, name, ok: false, error: error.message, durationMs: Date.now() - toolStarted });
        }
        messages.push({ role: 'tool', tool_call_id: call.id, name, content: truncateToolResult(result) });
      }
    }

    const summary = await this.#structuredChat({
      model,
      messages: [
        ...messages,
        { role: 'user', content: 'Araç kullanımını bitir. Yaptığın değişiklikleri abartmadan özetle. Testlerin geçtiğini iddia etme; DevCourt testleri ayrıca çalıştıracaktır.' }
      ],
      schema: FIX_SCHEMA,
      temperature: 0
    });
    aggregateUsage = addUsage(aggregateUsage, normalizeUsage(summary?.usage));
    const result = { ...parseJson(messageContent(summary)), toolAudit };
    return envelope(this, model, 'fix', { ...summary, usage: aggregateUsage }, result, started, {
      turns: toolAudit.length ? Math.max(...toolAudit.map((item) => item.turn)) : 1
    });
  }

  async #requireModel() {
    const models = await this.listModels();
    const selected = this.#selectModel(models);
    if (!selected) throw new Error(`${this.name} çalışıyor ancak kullanılabilir model bulunamadı`);
    return selected.name;
  }

  #selectModel(models) {
    if (this.configuredModel) return models.find((item) => item.name === this.configuredModel) ?? null;
    const preferred = ['qwen3-coder', 'qwen2.5-coder', 'deepseek-coder', 'codestral', 'granite-code', 'gpt-oss', 'qwen3', 'llama'];
    for (const hint of preferred) {
      const match = models.find((item) => item.name.toLowerCase().includes(hint));
      if (match) return match;
    }
    return models[0] ?? null;
  }

  async #structuredChat({ model, messages, schema, temperature }) {
    const payload = {
      model,
      messages,
      temperature,
      stream: false,
      response_format: { type: 'json_schema', json_schema: { name: 'devcourt_response', strict: true, schema } }
    };
    try { return await this.#chat(payload); }
    catch (error) {
      if (!/400|response_format|schema|unsupported/i.test(error.message)) throw error;
      return this.#chat({ model, messages, temperature, stream: false, response_format: { type: 'json_object' } });
    }
  }

  async #chat(payload) {
    return this.#request('/chat/completions', { method: 'POST', body: payload, timeoutMs: this.timeoutMs });
  }

  async #request(endpoint, { method = 'GET', body, timeoutMs = this.timeoutMs } = {}) {
    if (!this.baseUrl) throw new Error('Provider base URL is not configured');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = { accept: 'application/json' };
      if (body !== undefined) headers['content-type'] = 'application/json';
      if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal
      });
      const text = await response.text();
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 500)}`);
      return text ? JSON.parse(text) : {};
    } catch (error) {
      if (error?.name === 'AbortError') throw new Error(`${this.name} request timed out after ${timeoutMs} ms`);
      throw error;
    } finally { clearTimeout(timer); }
  }
}

function normalizeModels(models) {
  return (Array.isArray(models) ? models : []).map((item) => ({
    name: String(item?.id ?? item?.name ?? item?.model ?? ''),
    model: String(item?.id ?? item?.model ?? item?.name ?? ''),
    ownedBy: item?.owned_by ?? null
  })).filter((item) => item.name);
}

function normalizeAssistant(response) {
  const message = response?.choices?.[0]?.message ?? {};
  return {
    role: 'assistant',
    content: typeof message.content === 'string' ? message.content : '',
    ...(Array.isArray(message.tool_calls) && message.tool_calls.length ? { tool_calls: message.tool_calls } : {})
  };
}

function messageContent(response) {
  const content = response?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) return content.map((item) => item?.text ?? '').join('').trim();
  return '';
}

function parseJson(value) {
  const text = String(value ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  if (!text) throw new Error('Local provider returned empty structured output');
  try { return JSON.parse(text); }
  catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
    throw new Error('Local provider output was not valid JSON');
  }
}

function envelope(provider, model, mode, response, result, started, { turns }) {
  return {
    provider: provider.id,
    model,
    mode,
    durationMs: Date.now() - started,
    costUsd: 0,
    turns,
    sessionId: response?.id ?? null,
    usage: normalizeUsage(response?.usage),
    result,
    rawResult: messageContent(response).slice(0, 20_000)
  };
}

function normalizeUsage(value = {}) {
  return {
    promptTokens: number(value.prompt_tokens ?? value.input_tokens),
    outputTokens: number(value.completion_tokens ?? value.output_tokens),
    totalTokens: number(value.total_tokens) || number(value.prompt_tokens ?? value.input_tokens) + number(value.completion_tokens ?? value.output_tokens)
  };
}
function emptyUsage() { return { promptTokens: 0, outputTokens: 0, totalTokens: 0 }; }
function addUsage(a, b) { return { promptTokens: a.promptTokens + b.promptTokens, outputTokens: a.outputTokens + b.outputTokens, totalTokens: a.totalTokens + b.totalTokens }; }
function number(value) { const n = Number(value); return Number.isFinite(n) && n >= 0 ? n : 0; }
function clamp(value, min, max, fallback) { const n = Number(value); return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback; }
