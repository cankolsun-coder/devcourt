import {
  RuntimeError,
  RuntimeErrorCode,
  normalizeRuntimeError
} from '../agent-runtime/runtime-errors.mjs';

const DEFAULT_BASE_URL = 'http://127.0.0.1:11434';
const DEFAULT_TIMEOUT_MS = 5_000;

export class ProviderDoctor {
  constructor({
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS
  } = {}) {
    if (typeof fetchImpl !== 'function') {
      throw new TypeError('ProviderDoctor requires a fetch implementation');
    }

    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async diagnoseOllama({
    baseUrl = DEFAULT_BASE_URL,
    configuredModel = 'qwen3:8b',
    contextWindow = null,
    smokeTest = true,
    timeoutMs = this.timeoutMs,
    inferenceTimeoutMs = Math.max(timeoutMs, 45_000)
  } = {}) {
    const startedAt = Date.now();
    const normalizedBaseUrl = normalizeLoopbackUrl(baseUrl);

    const result = {
      provider: 'ollama_local',
      status: 'checking',
      checkedAt: new Date().toISOString(),
      baseUrl: normalizedBaseUrl,
      configuredModel: configuredModel || null,
      availableModels: [],
      modelReady: false,
      inferenceReady: false,
      context: {
        configuredWindow: positiveIntegerOrNull(contextWindow),
        source: positiveIntegerOrNull(contextWindow)
          ? 'configuration'
          : 'unknown'
      },
      latencyMs: null,
      checks: [],
      error: null
    };

    if (!configuredModel || !String(configuredModel).trim()) {
      return failDiagnosis(
        result,
        new RuntimeError({
          code: RuntimeErrorCode.MODEL_NOT_CONFIGURED,
          stage: 'provider_preflight',
          message: 'Ollama için yapılandırılmış bir model bulunamadı.'
        }),
        startedAt
      );
    }

    let tags;

    try {
      tags = await this.#requestJson(
        `${normalizedBaseUrl}/api/tags`,
        {
          method: 'GET',
          headers: { accept: 'application/json' }
        },
        {
          timeoutMs,
          stage: 'provider_preflight',
          requestErrorCode: RuntimeErrorCode.PROVIDER_UNREACHABLE,
          timeoutErrorCode: RuntimeErrorCode.PROVIDER_TIMEOUT
        }
      );

      result.checks.push({
        id: 'endpoint',
        status: 'pass',
        message: 'Ollama /api/tags endpoint erişilebilir.'
      });
    } catch (error) {
      return failDiagnosis(result, error, startedAt);
    }

    result.availableModels = Array.isArray(tags?.models)
      ? tags.models
        .map((item) => item?.name ?? item?.model)
        .filter(Boolean)
      : [];

    result.modelReady = result.availableModels.some((available) =>
      modelNamesMatch(available, configuredModel)
    );

    if (!result.modelReady) {
      result.checks.push({
        id: 'model',
        status: 'fail',
        message: `Yapılandırılmış model bulunamadı: ${configuredModel}`
      });

      return failDiagnosis(
        result,
        new RuntimeError({
          code: RuntimeErrorCode.MODEL_NOT_FOUND,
          stage: 'provider_preflight',
          message: `Configured Ollama model was not found: ${configuredModel}`,
          details: {
            configuredModel,
            availableModels: result.availableModels
          }
        }),
        startedAt
      );
    }

    result.checks.push({
      id: 'model',
      status: 'pass',
      message: `Model hazır: ${configuredModel}`
    });

    result.checks.push({
      id: 'context_metadata',
      status: result.context.configuredWindow ? 'pass' : 'info',
      message: result.context.configuredWindow
        ? `Context window: ${result.context.configuredWindow}`
        : 'Context window provider ayarlarında tanımlı değil.'
    });

    if (!smokeTest) {
      result.status = 'healthy';
      result.inferenceReady = null;
      result.latencyMs = Date.now() - startedAt;
      return result;
    }

    try {
      const inference = await this.#requestJson(
        `${normalizedBaseUrl}/api/generate`,
        {
          method: 'POST',
          headers: {
            accept: 'application/json',
            'content-type': 'application/json'
          },
          body: JSON.stringify({
            model: configuredModel,
            prompt: 'Reply with OK only.',
            stream: false,
            options: {
              temperature: 0,
              num_predict: 8
            }
          })
        },
        {
          timeoutMs,
          stage: 'provider_inference',
          requestErrorCode: RuntimeErrorCode.MODEL_INFERENCE_FAILED,
          timeoutErrorCode: RuntimeErrorCode.PROVIDER_TIMEOUT
        }
      );

      if (typeof inference?.response !== 'string') {
        throw new RuntimeError({
          code: RuntimeErrorCode.MODEL_INFERENCE_FAILED,
          stage: 'provider_inference',
          message: 'Ollama inference response did not contain text output.',
          details: {
            responseShape: inference && typeof inference === 'object'
              ? Object.keys(inference)
              : []
          }
        });
      }

      result.inferenceReady = true;
      result.status = 'healthy';
      result.checks.push({
        id: 'inference',
        status: 'pass',
        message: 'Minimal inference smoke testi başarılı.'
      });
    } catch (error) {
      result.checks.push({
        id: 'inference',
        status: 'fail',
        message: 'Minimal inference smoke testi başarısız.'
      });

      return failDiagnosis(result, error, startedAt);
    }

    result.latencyMs = Date.now() - startedAt;
    return result;
  }

  async #requestJson(url, options, {
    timeoutMs,
    stage,
    requestErrorCode,
    timeoutErrorCode
  }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await this.fetchImpl(url, {
        ...options,
        signal: controller.signal
      });

      if (!response?.ok) {
        throw new RuntimeError({
          code: requestErrorCode,
          stage,
          message: `Provider request failed with HTTP ${response?.status ?? 'unknown'}.`,
          details: {
            status: response?.status ?? null,
            endpoint: safeEndpoint(url)
          }
        });
      }

      try {
        return await response.json();
      } catch (error) {
        throw new RuntimeError({
          code: requestErrorCode,
          stage,
          message: 'Provider returned invalid JSON.',
          details: {
            endpoint: safeEndpoint(url)
          },
          cause: error
        });
      }
    } catch (error) {
      if (error instanceof RuntimeError) throw error;

      if (error?.name === 'AbortError') {
        throw new RuntimeError({
          code: timeoutErrorCode,
          stage,
          message: `Provider request timed out after ${timeoutMs} ms.`,
          retryable: true,
          details: {
            timeoutMs,
            endpoint: safeEndpoint(url)
          },
          cause: error
        });
      }

      throw normalizeRuntimeError(error, {
        code: requestErrorCode,
        stage,
        retryable: true,
        details: {
          endpoint: safeEndpoint(url)
        }
      });
    } finally {
      clearTimeout(timer);
    }
  }
}

export function normalizeLoopbackUrl(value) {
  const parsed = new URL(value || DEFAULT_BASE_URL);

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new TypeError('Provider URL must use http or https');
  }

  const allowedHosts = new Set([
    '127.0.0.1',
    'localhost',
    '::1',
    '[::1]'
  ]);

  if (!allowedHosts.has(parsed.hostname)) {
    throw new TypeError(
      'Ollama Provider Doctor only accepts loopback endpoints'
    );
  }

  parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  parsed.search = '';
  parsed.hash = '';

  return parsed.toString().replace(/\/$/, '');
}

function failDiagnosis(result, error, startedAt) {
  const normalized = normalizeRuntimeError(error, {
    stage: 'provider_preflight'
  });

  return {
    ...result,
    status: 'unavailable',
    inferenceReady: false,
    latencyMs: Date.now() - startedAt,
    error: normalized.toJSON()
  };
}

function modelNamesMatch(available, configured) {
  if (available === configured) return true;

  if (!String(configured).includes(':')) {
    return available === `${configured}:latest`;
  }

  return false;
}

function positiveIntegerOrNull(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function safeEndpoint(value) {
  try {
    const parsed = new URL(value);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return null;
  }
}
