import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { auditRepository } from '../src/audit-engine.mjs';

test('detects secrets, ' + 'TO' + 'DO markers, and missing tests', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'devcourt-audit-'));
  await mkdir(path.join(root, 'src'));
  await writeFile(path.join(root, '.env'), 'TOKEN=secret\n');
  await writeFile(path.join(root, 'README.md'), '# Example\n');
  await writeFile(path.join(root, 'package-lock.json'), '{}\n');
  await writeFile(path.join(root, 'src', 'app.js'), `// ${'TO' + 'DO'} ship this\n`);
  const report = await auditRepository(root);
  assert.ok(report.findings.some((item) => item.code === 'ENV_FILE_PRESENT'));
  assert.ok(report.findings.some((item) => item.code === 'TO' + 'DO_PRESENT'));
  assert.ok(report.findings.some((item) => item.code === 'TESTS_NOT_FOUND'));
  assert.equal(report.summary.releaseBlocked, true);
});
