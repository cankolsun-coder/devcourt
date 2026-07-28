import test from 'node:test';
import assert from 'node:assert/strict';
import { planTaskContext, summarizeContextPlan } from '../src/providers/context-planner.mjs';

test('uses a single context window when the task safely fits', () => {
  const plan = planTaskContext({
    profile: { mode: 'fix', estimatedInputTokens: 8_000, affectedFilePaths: ['index.html'] },
    status: { contextWindow: 32_768 },
    config: { contextReserveRatio: 0.28 }
  });
  assert.equal(plan.mode, 'single');
  assert.equal(plan.batchCount, 1);
  assert.ok(plan.usableTokens > 8_000);
});

test('partitions a large 91-file fix into bounded batches without rejecting Ollama', () => {
  const files = Array.from({ length: 91 }, (_, index) => `pages/page-${index + 1}.html`);
  const plan = planTaskContext({
    profile: { mode: 'fix', estimatedInputTokens: 87_900, affectedFilePaths: files },
    status: { contextWindow: 32_768 },
    config: { maxEstimatedInputTokens: 65_536, contextReserveRatio: 0.28 }
  });
  assert.equal(plan.mode, 'batched_fix');
  assert.ok(plan.batchCount > 1);
  assert.equal(plan.batches.flatMap((item) => item.files).length, 91);
  assert.ok(plan.batches.every((item) => item.estimatedTokens <= plan.usableTokens));
  assert.equal(summarizeContextPlan(plan).batchCount, plan.batchCount);
});

test('compresses oversized advisory evidence instead of failing provider selection', () => {
  const plan = planTaskContext({
    profile: { mode: 'advisory', estimatedInputTokens: 120_000, affectedFilePaths: [] },
    status: { contextWindow: 32_768 },
    config: { contextReserveRatio: 0.28 }
  });
  assert.equal(plan.mode, 'compressed_advisory');
  assert.ok(plan.compressionTargetTokens < plan.usableTokens);
});
