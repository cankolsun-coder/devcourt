const DEFAULT_RESERVE_RATIO = 0.28;
const MIN_USABLE_TOKENS = 4_096;

export function planTaskContext({ profile, status = {}, config = {} }) {
  const providerWindow = positive(status.contextWindow) || positive(config.contextWindow) || 32_768;
  const configuredLimit = positive(config.maxEstimatedInputTokens) || providerWindow;
  const hardLimit = Math.max(MIN_USABLE_TOKENS, Math.min(providerWindow, configuredLimit));
  const reserveRatio = clamp(Number(config.contextReserveRatio ?? DEFAULT_RESERVE_RATIO), 0.15, 0.5);
  const usableTokens = Math.max(MIN_USABLE_TOKENS, Math.floor(hardLimit * (1 - reserveRatio)));
  const estimatedTokens = Math.max(1, Number(profile.estimatedInputTokens) || 1);
  const files = Array.isArray(profile.affectedFilePaths) ? profile.affectedFilePaths : [];

  if (estimatedTokens <= usableTokens) {
    return {
      mode: 'single',
      hardLimit,
      usableTokens,
      estimatedTokens,
      batchCount: 1,
      batches: files.length ? [{ index: 1, files, estimatedTokens }] : [],
      reason: 'Task fits provider context budget.'
    };
  }

  if (profile.mode === 'fix' && files.length > 1) {
    const baseTokens = Math.min(7_000, Math.max(3_000, Math.floor(estimatedTokens * 0.12)));
    const perFileTokens = Math.max(900, Math.ceil((estimatedTokens - baseTokens) / files.length));
    const filesPerBatch = Math.max(1, Math.floor((usableTokens - baseTokens) / perFileTokens));
    const batches = chunk(files, filesPerBatch).map((batchFiles, index) => ({
      index: index + 1,
      files: batchFiles,
      estimatedTokens: Math.min(usableTokens, baseTokens + batchFiles.length * perFileTokens)
    }));
    return {
      mode: 'batched_fix',
      hardLimit,
      usableTokens,
      estimatedTokens,
      batchCount: batches.length,
      filesPerBatch,
      batches,
      reason: `Large fix will be executed in ${batches.length} bounded batches.`
    };
  }

  if (profile.mode === 'advisory') {
    return {
      mode: 'compressed_advisory',
      hardLimit,
      usableTokens,
      estimatedTokens,
      batchCount: 1,
      batches: [],
      compressionTargetTokens: Math.max(3_000, Math.floor(usableTokens * 0.72)),
      reason: 'Audit evidence will be deterministically compressed before inference.'
    };
  }

  return {
    mode: 'unsupported',
    hardLimit,
    usableTokens,
    estimatedTokens,
    batchCount: 0,
    batches: [],
    reason: 'Task exceeds context and cannot be safely partitioned.'
  };
}

export function summarizeContextPlan(plan) {
  if (!plan) return null;
  return {
    mode: plan.mode,
    hardLimit: plan.hardLimit,
    usableTokens: plan.usableTokens,
    estimatedTokens: plan.estimatedTokens,
    batchCount: plan.batchCount,
    filesPerBatch: plan.filesPerBatch ?? null,
    compressionTargetTokens: plan.compressionTargetTokens ?? null,
    reason: plan.reason
  };
}

function chunk(items, size) {
  const output = [];
  for (let index = 0; index < items.length; index += size) output.push(items.slice(index, index + size));
  return output;
}
function positive(value) { const number = Number(value); return Number.isFinite(number) && number > 0 ? number : 0; }
function clamp(value, min, max) { return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min; }
