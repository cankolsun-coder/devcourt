export const RuntimeErrorCode = Object.freeze({
  PROVIDER_UNREACHABLE: 'PROVIDER_UNREACHABLE',
  PROVIDER_TIMEOUT: 'PROVIDER_TIMEOUT',
  MODEL_NOT_CONFIGURED: 'MODEL_NOT_CONFIGURED',
  MODEL_NOT_FOUND: 'MODEL_NOT_FOUND',
  MODEL_INFERENCE_FAILED: 'MODEL_INFERENCE_FAILED',
  ROUTING_REJECTED: 'ROUTING_REJECTED',
  CONTEXT_LIMIT_EXCEEDED: 'CONTEXT_LIMIT_EXCEEDED',
  WORKSPACE_CREATION_FAILED: 'WORKSPACE_CREATION_FAILED',
  TOOL_PERMISSION_DENIED: 'TOOL_PERMISSION_DENIED',
  TOOL_TIMEOUT: 'TOOL_TIMEOUT',
  PATCH_REJECTED: 'PATCH_REJECTED',
  VERIFICATION_FAILED: 'VERIFICATION_FAILED',
  COURT_REJECTED: 'COURT_REJECTED',
  DELIVERY_FAILED: 'DELIVERY_FAILED',
  JOB_CANCELLED: 'JOB_CANCELLED',
  RETRY_NOT_ALLOWED: 'RETRY_NOT_ALLOWED',
  DUPLICATE_RETRY: 'DUPLICATE_RETRY'
});

const POLICY = Object.freeze({
  [RuntimeErrorCode.PROVIDER_UNREACHABLE]: {
    retryable: true,
    suggestedAction: 'Provider servisinin çalıştığını ve endpoint ayarını kontrol edin.'
  },
  [RuntimeErrorCode.PROVIDER_TIMEOUT]: {
    retryable: true,
    suggestedAction: 'Provider yanıt süresini kontrol edin veya timeout değerini artırın.'
  },
  [RuntimeErrorCode.MODEL_NOT_CONFIGURED]: {
    retryable: false,
    suggestedAction: 'Provider için kullanılacak modeli seçin.'
  },
  [RuntimeErrorCode.MODEL_NOT_FOUND]: {
    retryable: true,
    suggestedAction: 'Modeli indirin veya kurulu modellerden birini seçin.'
  },
  [RuntimeErrorCode.MODEL_INFERENCE_FAILED]: {
    retryable: true,
    suggestedAction: 'Model loglarını, belleği ve context boyutunu kontrol edin.'
  },
  [RuntimeErrorCode.ROUTING_REJECTED]: {
    retryable: false,
    suggestedAction: 'Provider politikası, risk seviyesi ve bütçe ayarlarını kontrol edin.'
  },
  [RuntimeErrorCode.CONTEXT_LIMIT_EXCEEDED]: {
    retryable: true,
    suggestedAction: 'Görevi daha küçük batch gruplarına ayırın.'
  },
  [RuntimeErrorCode.WORKSPACE_CREATION_FAILED]: {
    retryable: true,
    suggestedAction: 'Workspace yolu, disk alanı ve dosya izinlerini kontrol edin.'
  },
  [RuntimeErrorCode.TOOL_PERMISSION_DENIED]: {
    retryable: false,
    suggestedAction: 'İlgili araç için gerekli güvenlik iznini verin.'
  },
  [RuntimeErrorCode.TOOL_TIMEOUT]: {
    retryable: true,
    suggestedAction: 'Araç komutunu ve timeout politikasını kontrol edin.'
  },
  [RuntimeErrorCode.PATCH_REJECTED]: {
    retryable: true,
    suggestedAction: 'Dosyayı yeniden okuyup patch işlemini güncel içerik üzerinde tekrarlayın.'
  },
  [RuntimeErrorCode.VERIFICATION_FAILED]: {
    retryable: true,
    suggestedAction: 'Başarısız test veya doğrulama çıktısını inceleyin.'
  },
  [RuntimeErrorCode.COURT_REJECTED]: {
    retryable: false,
    suggestedAction: 'Court gerekçesini ve eksik kanıtları inceleyin.'
  },
  [RuntimeErrorCode.DELIVERY_FAILED]: {
    retryable: true,
    suggestedAction: 'GitHub erişimi, branch koruması ve PR izinlerini kontrol edin.'
  },
  [RuntimeErrorCode.JOB_CANCELLED]: {
    retryable: false,
    suggestedAction: 'İş kullanıcı tarafından iptal edildi.'
  },
  [RuntimeErrorCode.RETRY_NOT_ALLOWED]: {
    retryable: false,
    suggestedAction: 'İşin mevcut durumunun yeniden denemeye uygun olup olmadığını kontrol edin.'
  },
  [RuntimeErrorCode.DUPLICATE_RETRY]: {
    retryable: false,
    suggestedAction: 'Mevcut retry işinin tamamlanmasını bekleyin.'
  }
});

const VALID_CODES = new Set(Object.values(RuntimeErrorCode));

export class RuntimeError extends Error {
  constructor({
    code,
    stage = 'unknown',
    message,
    retryable,
    details = null,
    suggestedAction,
    cause
  } = {}) {
    if (!VALID_CODES.has(code)) {
      throw new TypeError(`Unsupported runtime error code: ${code}`);
    }

    const policy = POLICY[code] ?? {
      retryable: false,
      suggestedAction: 'Runtime loglarını inceleyin.'
    };

    super(message || code, cause ? { cause } : undefined);

    this.name = 'RuntimeError';
    this.code = code;
    this.stage = stage;
    this.retryable = retryable ?? policy.retryable;
    this.details = redactRuntimeDetails(details);
    this.suggestedAction = suggestedAction ?? policy.suggestedAction;
  }

  toJSON() {
    return {
      name: this.name,
      code: this.code,
      stage: this.stage,
      message: redactString(this.message),
      retryable: this.retryable,
      details: this.details,
      suggestedAction: this.suggestedAction
    };
  }
}

export function normalizeRuntimeError(error, defaults = {}) {
  if (error instanceof RuntimeError) return error;

  const code = defaults.code ?? inferRuntimeErrorCode(error);

  return new RuntimeError({
    code,
    stage: defaults.stage ?? 'unknown',
    message: defaults.message ?? error?.message ?? String(error),
    retryable: defaults.retryable,
    suggestedAction: defaults.suggestedAction,
    details: {
      ...(defaults.details ?? {}),
      originalError: {
        name: error?.name ?? 'Error',
        code: error?.code ?? null
      }
    },
    cause: error
  });
}

export function serializeRuntimeError(error, defaults = {}) {
  return normalizeRuntimeError(error, defaults).toJSON();
}

export function redactRuntimeDetails(value) {
  return redactValue(value, '', new WeakSet());
}

function inferRuntimeErrorCode(error) {
  if (error?.name === 'AbortError') {
    return RuntimeErrorCode.PROVIDER_TIMEOUT;
  }

  if (
    ['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ECONNRESET']
      .includes(error?.code)
  ) {
    return RuntimeErrorCode.PROVIDER_UNREACHABLE;
  }

  return RuntimeErrorCode.MODEL_INFERENCE_FAILED;
}

function redactValue(value, key, seen) {
  if (isSensitiveKey(key)) return '[REDACTED]';

  if (value === null || value === undefined) return value;

  if (typeof value === 'string') {
    if (isStringTokenKey(key)) return '[REDACTED]';
    return redactString(value);
  }

  if (typeof value !== 'object') return value;

  if (seen.has(value)) return '[CIRCULAR]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, key, seen));
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
      code: value.code ?? null
    };
  }

  return Object.fromEntries(
    Object.entries(value).map(([childKey, childValue]) => [
      childKey,
      redactValue(childValue, childKey, seen)
    ])
  );
}

function isSensitiveKey(key) {
  return /^(prompt|prompts|messages|authorization|password|secret|api[-_]?key|private[-_]?key|access[-_]?token|refresh[-_]?token|raw[-_]?response)$/i.test(
    key
  );
}

function isStringTokenKey(key) {
  return /^(token|auth[-_]?token|bearer[-_]?token)$/i.test(key);
}

function redactString(value) {
  return String(value)
    .replace(
      /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,
      'Bearer [REDACTED]'
    )
    .replace(
      /\b(?:sk-ant|sk-proj|sk|ghp|github_pat|xoxb|xoxp|xoxa|xoxr)[-_][A-Za-z0-9_-]{8,}\b/g,
      '[REDACTED]'
    );
}
