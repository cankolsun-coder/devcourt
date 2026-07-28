import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const DEFAULT_API_VERSION = '2026-03-10';
const DEFAULT_TEXT_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.html', '.css', '.scss',
  '.md', '.yml', '.yaml', '.toml', '.sql', '.xml', '.txt', '.sh', '.py', '.rb', '.go', '.java'
]);
const TEXT_FILENAMES = new Set([
  'Dockerfile', 'Makefile', 'Procfile', '.gitignore', '.editorconfig', '_headers', '_redirects',
  'LICENSE', 'README', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'
]);

export class GitHubRepositoryProvider {
  constructor({
    repository,
    ref = 'main',
    token,
    apiBase = 'https://api.github.com',
    apiVersion = DEFAULT_API_VERSION,
    fetchImpl = globalThis.fetch,
    maxFiles = 5_000,
    maxFileBytes = 1_000_000,
    maxTotalBytes = 50_000_000,
    concurrency = 8
  }) {
    const parsed = parseRepositorySlug(repository);
    if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl must be a function');
    if (typeof token !== 'string' || !token.trim()) throw new TypeError('A GitHub token is required');
    this.owner = parsed.owner;
    this.repo = parsed.repo;
    this.ref = required(ref, 'ref');
    this.token = token.trim();
    this.apiBase = apiBase.replace(/\/$/, '');
    this.apiVersion = apiVersion;
    this.fetchImpl = fetchImpl;
    this.maxFiles = maxFiles;
    this.maxFileBytes = maxFileBytes;
    this.maxTotalBytes = maxTotalBytes;
    this.concurrency = concurrency;
  }

  get id() { return 'github-rest-readonly'; }
  get repository() { return `${this.owner}/${this.repo}`; }

  async listBranches({ maximum = 500 } = {}) {
    const branches = [];
    for (let page = 1; page <= 5 && branches.length < maximum; page += 1) {
      const batch = await this.#request(`/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/branches?per_page=100&page=${page}`);
      if (!Array.isArray(batch)) throw new Error('GitHub branch response is invalid');
      for (const item of batch) {
        if (!item?.name || !item?.commit?.sha) continue;
        branches.push({
          name: item.name,
          logicalName: item.name,
          commitSha: item.commit.sha,
          protected: item.protected === true,
          current: item.name === this.ref,
          remote: true
        });
        if (branches.length >= maximum) break;
      }
      if (batch.length < 100) break;
    }
    return { provider: this.id, repository: this.repository, selectedRef: this.ref, branches };
  }

  async getBranch(ref = this.ref) {
    const branch = required(ref, 'ref');
    const payload = await this.#request(`/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/branches/${encodeURIComponent(branch)}`);
    return {
      name: payload.name ?? branch,
      commitSha: payload.commit?.sha ?? null,
      protected: payload.protected === true
    };
  }

  async checkoutReadOnly() {
    const rootPath = await mkdtemp(path.join(tmpdir(), 'devcourt-github-'));
    try {
      const branch = await this.getBranch(this.ref);
      const tree = await this.#request(`/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/git/trees/${encodeURIComponent(this.ref)}?recursive=1`);
      if (tree.truncated) throw new Error('GitHub returned a truncated recursive tree; use a sandbox git checkout for this repository');
      const candidates = (tree.tree ?? [])
        .filter((item) => item.type === 'blob' && item.mode !== '120000')
        .filter((item) => isTextCandidate(item.path))
        .filter((item) => Number(item.size ?? 0) <= this.maxFileBytes);
      if (candidates.length > this.maxFiles) throw new Error(`Repository exceeds read-only snapshot file limit (${candidates.length}/${this.maxFiles})`);
      const totalBytes = candidates.reduce((sum, item) => sum + Number(item.size ?? 0), 0);
      if (totalBytes > this.maxTotalBytes) throw new Error(`Repository exceeds read-only snapshot byte limit (${totalBytes}/${this.maxTotalBytes})`);

      await mapLimit(candidates, this.concurrency, async (item) => {
        const safeRelative = normalizeRepositoryPath(item.path);
        const blob = await this.#request(`/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/git/blobs/${encodeURIComponent(item.sha)}`);
        if (blob.encoding !== 'base64' || typeof blob.content !== 'string') throw new Error(`Unsupported blob encoding for ${safeRelative}`);
        const bytes = Buffer.from(blob.content.replace(/\s/g, ''), 'base64');
        if (bytes.length > this.maxFileBytes) throw new Error(`Blob exceeds file limit after decode: ${safeRelative}`);
        const absolute = path.join(rootPath, ...safeRelative.split('/'));
        await mkdir(path.dirname(absolute), { recursive: true });
        await writeFile(absolute, bytes);
      });

      return {
        provider: this.id,
        repository: this.repository,
        ref: this.ref,
        rootPath,
        fileCount: candidates.length,
        totalBytes,
        treeSha: tree.sha ?? null,
        commitSha: branch.commitSha,
        protectedBranch: branch.protected,
        cleanup: async () => rm(rootPath, { recursive: true, force: true })
      };
    } catch (error) {
      await rm(rootPath, { recursive: true, force: true });
      throw error;
    }
  }

  async #request(endpoint) {
    const response = await this.fetchImpl(`${this.apiBase}${endpoint}`, {
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${this.token}`,
        'x-github-api-version': this.apiVersion,
        'user-agent': 'DevCourt/0.7.0'
      }
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = payload?.message || `GitHub API request failed with ${response.status}`;
      throw new Error(message);
    }
    return payload;
  }
}

export function parseRepositorySlug(value) {
  const raw = required(value, 'repository').replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/^\/+|\/+$/g, '');
  const [owner, repo, ...rest] = raw.split('/');
  if (!owner || !repo || rest.length) throw new TypeError('repository must use owner/name format');
  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) throw new TypeError('repository contains unsupported characters');
  return { owner, repo };
}

export function normalizeRepositoryPath(value) {
  const raw = required(value, 'repository path').replaceAll('\\', '/');
  if (raw.includes('\0') || raw.startsWith('/') || /^[A-Za-z]:\//.test(raw)) throw new Error(`Unsafe repository path: ${value}`);
  const normalized = path.posix.normalize(raw);
  if (normalized === '..' || normalized.startsWith('../') || normalized.includes('/../')) throw new Error(`Unsafe repository path: ${value}`);
  return normalized;
}

function isTextCandidate(filePath) {
  const base = path.posix.basename(filePath);
  if (TEXT_FILENAMES.has(base) || base.startsWith('README.')) return true;
  return DEFAULT_TEXT_EXTENSIONS.has(path.posix.extname(base).toLowerCase());
}

async function mapLimit(items, limit, worker) {
  const queue = [...items];
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length || 1)) }, async () => {
    while (queue.length) {
      const item = queue.shift();
      if (item) await worker(item);
    }
  });
  await Promise.all(workers);
}

function required(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${label} must be a non-empty string`);
  return value.trim();
}
