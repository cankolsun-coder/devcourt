import { mkdir, writeFile, readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { sha256 } from '../hash.mjs';

export class ChangeArtifactStore {
  constructor({ root }) { this.root = path.resolve(root); }

  async persistExecution({ execution, proposal }) {
    const root = path.join(this.root, 'executions', safe(execution.id));
    await mkdir(path.join(root, 'files'), { recursive: true, mode: 0o700 });
    const files = proposal?.diff?.files ?? [];
    const fileManifest = [];
    for (const file of files) {
      const relative = safeRelative(file.path);
      const fileRoot = path.join(root, 'files', relative);
      await mkdir(fileRoot, { recursive: true, mode: 0o700 });
      const before = String(file.before ?? '');
      const after = String(file.after ?? '');
      await writeFile(path.join(fileRoot, 'before.txt'), before, { mode: 0o600 });
      await writeFile(path.join(fileRoot, 'after.txt'), after, { mode: 0o600 });
      fileManifest.push({ path: file.path, status: file.status, beforeBytes: Buffer.byteLength(before), afterBytes: Buffer.byteLength(after), beforeSha256: sha256(before), afterSha256: sha256(after), artifactPath: path.relative(this.root, fileRoot).replaceAll('\\', '/') });
    }
    if (proposal?.diff?.patch) await writeFile(path.join(root, 'diff.patch'), proposal.diff.patch, { mode: 0o600 });
    await writeFile(path.join(root, 'proposal.json'), JSON.stringify(sanitize(proposal), null, 2), { mode: 0o600 });
    const manifest = {
      schemaVersion: 1,
      executionId: execution.id,
      proposalId: proposal?.id ?? null,
      createdAt: new Date().toISOString(),
      workspace: proposal?.workspace ?? null,
      source: { projectId: execution.projectId, branch: execution.branch, targetBranch: execution.targetBranch, commitSha: execution.commitSha },
      files: fileManifest,
      patch: proposal?.diff?.patch ? path.join(root, 'diff.patch') : null,
      proposal: path.join(root, 'proposal.json'),
      retention: { workspaceRetained: proposal?.workspace?.retained === true, artifactRoot: root }
    };
    await writeFile(path.join(root, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
    return { root, manifestPath: path.join(root, 'manifest.json'), manifest };
  }

  async persistExecutionState(execution) {
    const root = path.join(this.root, 'executions', safe(execution.id));
    await mkdir(root, { recursive: true, mode: 0o700 });
    await writeFile(path.join(root, 'execution.json'), JSON.stringify(sanitize(execution), null, 2), { mode: 0o600 });
    return path.join(root, 'execution.json');
  }

  async getManifest(executionId) {
    const file = path.join(this.root, 'executions', safe(executionId), 'manifest.json');
    await access(file);
    return JSON.parse(await readFile(file, 'utf8'));
  }

  async readFileArtifact(executionId, relativePath, side = 'after') {
    const manifest = await this.getManifest(executionId);
    const entry = manifest.files.find((item) => item.path === relativePath);
    if (!entry) throw new Error('Execution file artifact not found.');
    if (!['before', 'after'].includes(side)) throw new Error('Artifact side must be before or after.');
    const file = path.join(this.root, 'executions', safe(executionId), 'files', safeRelative(relativePath), `${side}.txt`);
    return { executionId, path: relativePath, side, content: await readFile(file, 'utf8'), sha256: side === 'before' ? entry.beforeSha256 : entry.afterSha256 };
  }
}

function safe(value) { return String(value || 'execution').replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 100); }
function safeRelative(value) {
  const normalized = String(value || '').replaceAll('\\', '/');
  if (!normalized || normalized.startsWith('/') || normalized.includes('\0')) throw new Error('Unsafe artifact path.');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.some((part) => part === '..')) throw new Error('Unsafe artifact path.');
  return parts.join('/');
}
function sanitize(value) { try { return JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? String(item) : item)); } catch { return { text: String(value) }; } }
