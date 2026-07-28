import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function rewindWorkspace(proposal) {
  const root = proposal?.workspace?.rootPath;
  if (!root || proposal.workspace.retained !== true) throw new Error('Bu düzeltme workspace’i saklanmamış; rewind kullanılamaz.');
  await access(root);
  const files = proposal.diff?.files ?? [];
  for (const file of files) {
    const target = safeJoin(root, file.path);
    if (file.status === 'added') {
      await rm(target, { force: true });
      continue;
    }
    if (file.status === 'deleted' || file.status === 'modified') {
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, file.before ?? '', 'utf8');
    }
  }
  return { ok: true, workspaceRoot: root, restoredFiles: files.length, rewoundAt: new Date().toISOString() };
}

export async function inspectWorkspaceFile(proposal, relativePath) {
  const root = proposal?.workspace?.rootPath;
  if (!root) throw new Error('Workspace bulunamadı');
  const target = safeJoin(root, relativePath);
  return readFile(target, 'utf8');
}

function safeJoin(root, relativePath) {
  const absolute = path.resolve(root, relativePath);
  if (absolute !== path.resolve(root) && !absolute.startsWith(`${path.resolve(root)}${path.sep}`)) throw new Error('Unsafe workspace path');
  return absolute;
}
