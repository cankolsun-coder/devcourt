import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseRepositorySlug } from '../providers/github-repository-provider.mjs';
import { githubHeaders } from '../github-app-auth.mjs';

export class DeliveryService {
  constructor({ fetchImpl = globalThis.fetch, apiBase = 'https://api.github.com', localPatchRoot = null, onStep = null } = {}) {
    this.fetchImpl = fetchImpl;
    this.apiBase = apiBase.replace(/\/$/, '');
    this.localPatchRoot = localPatchRoot;
    this.onStep = onStep;
  }

  async createGitHubPullRequest({ repository, token, base, head, title, body, diff, onStep = this.onStep } = {}) {
    if (typeof token !== 'string' || !token.trim()) throw new Error('GitHub delivery token is required.');
    const { owner, repo } = parseRepositorySlug(repository);
    const transactionId = `DLV-${randomUUID()}`;
    const steps = [];
    const runStep = async (id, label, action, fn) => {
      const startedAt = new Date().toISOString();
      const step = { id, label, status: 'running', startedAt, completedAt: null, details: null, error: null };
      steps.push(step);
      await onStep?.({ transactionId, ...step });
      try {
        const details = await fn();
        Object.assign(step, { status: 'completed', completedAt: new Date().toISOString(), details });
        await onStep?.({ transactionId, ...step });
        return details;
      } catch (error) {
        Object.assign(step, { status: 'failed', completedAt: new Date().toISOString(), error: error.message });
        await onStep?.({ transactionId, ...step });
        throw error;
      }
    };

    const headers = githubHeaders(token, 'DevCourt/0.9.1');
    const baseRef = await runStep('resolve_base', 'Base branch commitini çöz', 'resolve_base', async () => {
      const ref = await this.#request(`/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(base)}`, { headers });
      if (!ref.object?.sha) throw new Error('GitHub base branch SHA bulunamadı.');
      return { branch: base, sha: ref.object.sha };
    });
    const existing = await runStep('check_head', 'Agent branch çakışmasını kontrol et', 'check_head', async () => {
      const result = await this.#request(`/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(head)}`, { headers, allow404: true });
      if (result?.object?.sha) throw new Error(`GitHub branch already exists: ${head}`);
      return { branch: head, exists: false };
    });
    const baseCommit = await this.#request(`/repos/${owner}/${repo}/git/commits/${encodeURIComponent(baseRef.sha)}`, { headers });
    const treeEntries = [];
    for (const file of diff?.files ?? []) {
      if (!['added', 'modified', 'deleted'].includes(file.status)) continue;
      if (file.status === 'deleted') treeEntries.push({ path: file.path, mode: '100644', type: 'blob', sha: null });
      else treeEntries.push({ path: file.path, mode: '100644', type: 'blob', content: String(file.after ?? '') });
    }
    if (!treeEntries.length) throw new Error('No changed files available for GitHub delivery.');

    const tree = await runStep('create_tree', 'Git tree oluştur', 'create_tree', async () => {
      const result = await this.#request(`/repos/${owner}/${repo}/git/trees`, { method: 'POST', headers, body: { base_tree: baseCommit.tree?.sha, tree: treeEntries } });
      return { treeSha: result.sha, entries: treeEntries.length };
    });
    const commit = await runStep('create_commit', 'Commit oluştur', 'create_commit', async () => {
      const result = await this.#request(`/repos/${owner}/${repo}/git/commits`, { method: 'POST', headers, body: { message: title, tree: tree.treeSha, parents: [baseRef.sha] } });
      return { commitSha: result.sha, message: title, url: result.html_url ?? null };
    });
    const push = await runStep('push_branch', 'Agent branch push et', 'push_branch', async () => {
      const result = await this.#request(`/repos/${owner}/${repo}/git/refs`, { method: 'POST', headers, body: { ref: `refs/heads/${head}`, sha: commit.commitSha } });
      return { ref: result.ref ?? `refs/heads/${head}`, sha: result.object?.sha ?? commit.commitSha };
    });
    const pull = await runStep('create_pr', 'Pull Request oluştur', 'create_pr', async () => {
      const result = await this.#request(`/repos/${owner}/${repo}/pulls`, { method: 'POST', headers, body: { title, head, base, body } });
      return { number: result.number, url: result.html_url, state: result.state, draft: result.draft ?? false, mergeable: result.mergeable ?? null };
    });

    return {
      provider: 'github', repository: `${owner}/${repo}`, transactionId, branch: head, base,
      baseCommit: { sha: baseRef.sha, branch: base },
      commit: { sha: commit.commitSha, message: commit.message, url: commit.url },
      push,
      pullRequest: pull,
      steps,
      changedFiles: treeEntries.map((item) => item.path),
      completedAt: new Date().toISOString(),
      statement: 'DevCourt GitHub API Git Database akışı ile tree → commit → ref update(push) → pull request adımlarını tamamladı.'
    };
  }

  async createLocalPatch({ diff, filePath }) {
    const patch = String(diff?.patch ?? '');
    if (!patch) throw new Error('Patch artifact is empty.');
    if (!filePath) throw new Error('Patch artifact path is required.');
    await mkdir(path.dirname(path.resolve(filePath)), { recursive: true });
    await writeFile(path.resolve(filePath), patch, 'utf8');
    return { provider: 'local_patch', path: filePath, bytes: Buffer.byteLength(patch), completedAt: new Date().toISOString(), steps: [{ id: 'write_patch', label: 'Patch artifact yaz', status: 'completed' }] };
  }

  async #request(endpoint, { method = 'GET', headers, body, allow404 = false } = {}) {
    const response = await this.fetchImpl(`${this.apiBase}${endpoint}`, {
      method,
      headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const payload = await response.json().catch(() => ({}));
    if (response.status === 404 && allow404) return null;
    if (!response.ok) throw new Error(payload.message || `GitHub API request failed (${response.status})`);
    return payload;
  }
}
