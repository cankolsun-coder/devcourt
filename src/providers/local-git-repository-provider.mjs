import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Read-only branch provider for a local Git repository.
 *
 * The selected ref is exported with `git archive` into a temporary directory.
 * The user's checkout, index and working tree are never switched or modified.
 */
export class LocalGitRepositoryProvider {
  constructor({ rootPath, ref = 'HEAD', exec = execFileAsync } = {}) {
    if (typeof rootPath !== 'string' || !rootPath.trim()) throw new TypeError('rootPath is required');
    this.rootPath = path.resolve(rootPath.trim());
    this.ref = normalizeGitRef(ref);
    this.exec = exec;
  }

  get id() { return 'local-git-readonly'; }

  async inspect() {
    await this.#assertRepository();
    const [currentBranch, commitSha, treeSha, status] = await Promise.all([
      this.#optionalGit(['branch', '--show-current']),
      this.resolveCommit(this.ref),
      this.#git(['rev-parse', '--verify', '--end-of-options', `${this.ref}^{tree}`]),
      this.#git(['status', '--porcelain=v1', '--untracked-files=normal'])
    ]);
    return {
      provider: this.id,
      rootPath: this.rootPath,
      selectedRef: this.ref,
      currentBranch: currentBranch || null,
      commitSha,
      treeSha,
      dirty: Boolean(status.trim()),
      workingTreeChanges: status.trim() ? status.trim().split('\n').length : 0
    };
  }

  async listBranches() {
    await this.#assertRepository();
    const [raw, currentBranch] = await Promise.all([
      this.#git([
        'for-each-ref',
        '--sort=-committerdate',
        '--format=%(refname:short)%09%(objectname)%09%(committerdate:iso-strict)%09%(authorname)',
        'refs/heads',
        'refs/remotes/origin'
      ]),
      this.#optionalGit(['branch', '--show-current'])
    ]);

    const byName = new Map();
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      const [name, commitSha, committedAt, author] = line.split('\t');
      if (!name || name === 'origin/HEAD') continue;
      const isRemote = name.startsWith('origin/');
      const logicalName = isRemote ? name.slice('origin/'.length) : name;
      const key = logicalName;
      const candidate = {
        name: isRemote ? name : logicalName,
        logicalName,
        commitSha,
        committedAt: committedAt || null,
        author: author || null,
        current: logicalName === currentBranch,
        remote: isRemote,
        protected: false
      };
      const existing = byName.get(key);
      // Prefer a local branch over origin/<branch> when both point to the same line of work.
      if (!existing || (existing.remote && !candidate.remote)) byName.set(key, candidate);
    }

    return {
      provider: this.id,
      currentBranch: currentBranch || null,
      selectedRef: this.ref,
      branches: [...byName.values()]
    };
  }

  async resolveCommit(ref = this.ref) {
    const normalized = normalizeGitRef(ref);
    await this.#assertRepository();
    return this.#git(['rev-parse', '--verify', '--end-of-options', `${normalized}^{commit}`]);
  }

  async checkoutReadOnly() {
    await this.#assertRepository();
    const commitSha = await this.resolveCommit(this.ref);
    const treeSha = await this.#git(['rev-parse', '--verify', '--end-of-options', `${commitSha}^{tree}`]);
    const temporaryRoot = await mkdtemp(path.join(tmpdir(), 'devcourt-local-git-'));
    const snapshotRoot = path.join(temporaryRoot, 'repository');
    const archivePath = path.join(temporaryRoot, 'repository.tar');
    await mkdir(snapshotRoot, { recursive: true });

    try {
      await this.#git(['archive', '--format=tar', `--output=${archivePath}`, commitSha], { maxBuffer: 4 * 1024 * 1024 });
      await stat(archivePath);
      await this.exec('tar', ['-xf', archivePath, '-C', snapshotRoot], { maxBuffer: 4 * 1024 * 1024 });
      const metadata = await this.inspect();
      return {
        provider: this.id,
        rootPath: snapshotRoot,
        repositoryRoot: this.rootPath,
        ref: this.ref,
        commitSha,
        treeSha,
        dirtySourceWorkingTree: metadata.dirty,
        sourceWorkingTreeChanges: metadata.workingTreeChanges,
        cleanup: async () => rm(temporaryRoot, { recursive: true, force: true })
      };
    } catch (error) {
      await rm(temporaryRoot, { recursive: true, force: true });
      throw error;
    }
  }

  async #assertRepository() {
    const inside = await this.#optionalGit(['rev-parse', '--is-inside-work-tree']);
    if (inside !== 'true') throw new Error('Local project is not a Git working tree');
  }

  async #git(args, options = {}) {
    try {
      const { stdout } = await this.exec('git', ['-C', this.rootPath, ...args], {
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
        ...options
      });
      return String(stdout ?? '').trim();
    } catch (error) {
      const detail = String(error?.stderr ?? error?.message ?? error).trim();
      throw new Error(`Git operation failed: ${detail || args.join(' ')}`);
    }
  }

  async #optionalGit(args) {
    try { return await this.#git(args); }
    catch { return ''; }
  }
}

export function normalizeGitRef(value) {
  const ref = typeof value === 'string' && value.trim() ? value.trim() : 'HEAD';
  if (ref.startsWith('-') || /[\u0000-\u001f\u007f\s~^:?*[\\]/.test(ref) || ref.includes('..') || ref.includes('@{') || ref.endsWith('.') || ref.endsWith('/') || ref.includes('//')) {
    throw new TypeError('Unsupported Git branch or ref name');
  }
  return ref;
}
