import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildFileDiff } from '../src/diff-engine.mjs';
import { analyzeProductMarket } from '../src/market-intelligence-engine.mjs';
import { canTransitionCase, nextCaseActions } from '../src/case-engine.mjs';
import { rewindWorkspace } from '../src/rewind-engine.mjs';

test('builds a line-level Glass Box diff with additions and removals', () => {
  const diff = buildFileDiff({ path: 'src/example.js', before: 'one\ntwo\nthree', after: 'one\nTWO\nthree\nfour' });
  assert.equal(diff.path, 'src/example.js');
  assert.ok(diff.added >= 2);
  assert.ok(diff.removed >= 1);
  assert.ok(diff.operations.some((item) => item.type === 'add'));
  assert.ok(diff.operations.some((item) => item.type === 'remove'));
});

test('detects inflated reference-price and discount-framing campaign signals', () => {
  const analysis = analyzeProductMarket({
    name: 'Example Serum',
    ownPrice: 900,
    offers: [{ seller: 'Competitor', domain: 'example.com', price: 700, referencePrice: 1100, historicalMaxPrice: 850, previousPrice: 850, shippingCost: 40 }]
  });
  assert.equal(analysis.summary.marketPosition, 'above_market');
  assert.ok(analysis.anomalies.some((item) => item.type === 'inflated_reference_price'));
  assert.ok(analysis.recommendations.length > 0);
});

test('enforces Case Engine lifecycle transitions', () => {
  assert.equal(canTransitionCase('proposed', 'accepted'), true);
  assert.equal(canTransitionCase('proposed', 'resolved'), false);
  assert.deepEqual(nextCaseActions({ status: 'accepted' }), ['start', 'dismiss', 'controlled_fix']);
});

test('rewinds a retained isolated workspace from stored before snapshots', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'devcourt-rewind-'));
  const file = path.join(root, 'example.txt');
  await writeFile(file, 'after', 'utf8');
  const proposal = {
    id: 'FIX-REWIND',
    workspace: { rootPath: root, retained: true },
    diff: { files: [{ path: 'example.txt', status: 'modified', before: 'before', after: 'after' }] }
  };
  const result = await rewindWorkspace(proposal);
  assert.equal(result.ok, true);
  assert.equal(await readFile(file, 'utf8'), 'before');
});
