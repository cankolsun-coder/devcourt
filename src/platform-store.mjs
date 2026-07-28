import { DEFAULT_SKILL_PACK_IDS, normalizeSkillIds } from './skill-ids.mjs';
import { mkdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const DEFAULT_STATE = Object.freeze({
  schemaVersion: 1,
  activeProjectId: null,
  projects: [],
  preferences: {
    locale: 'tr-TR',
    autoRefreshSeconds: 30,
    theme: 'system'
  }
});

const BLOCKED_LOCAL_ROOTS = [
  '/etc', '/private/etc', '/System', '/Library/Keychains', '/var/db', '/private/var/db'
];

export class JsonPlatformStore {
  constructor(filePath) {
    this.filePath = path.resolve(filePath);
    this.writeQueue = Promise.resolve();
  }

  async read() {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return normalizeState(parsed);
    } catch (error) {
      if (error?.code === 'ENOENT') return structuredClone(DEFAULT_STATE);
      throw error;
    }
  }

  async initialize(defaultProject = null) {
    const current = await this.read();
    if (current.projects.length || !defaultProject) return current;
    const project = normalizeProject(defaultProject);
    return this.#write({ ...current, activeProjectId: project.id, projects: [project] });
  }

  async listProjects() {
    return (await this.read()).projects;
  }

  async getProject(projectId) {
    return (await this.read()).projects.find((item) => item.id === projectId) ?? null;
  }

  async getActiveProject() {
    const state = await this.read();
    return state.projects.find((item) => item.id === state.activeProjectId) ?? state.projects[0] ?? null;
  }

  async addProject(input) {
    const state = await this.read();
    const project = normalizeProject({ ...input, id: input.id ?? `PRJ-${randomUUID()}` });
    if (state.projects.some((item) => item.id === project.id)) throw new Error('Project id already exists');
    if (project.kind === 'github' && state.projects.some((item) => item.kind === 'github' && item.repository === project.repository && item.ref === project.ref)) {
      throw new Error('This GitHub repository and branch are already connected');
    }
    if (project.kind === 'local' && state.projects.some((item) => item.kind === 'local' && item.rootPath === project.rootPath)) {
      throw new Error('This local repository is already connected');
    }
    const next = { ...state, projects: [...state.projects, project], activeProjectId: state.activeProjectId ?? project.id };
    await this.#write(next);
    return project;
  }

  async updateProject(projectId, patch) {
    const state = await this.read();
    const index = state.projects.findIndex((item) => item.id === projectId);
    if (index === -1) throw new Error('Project not found');
    const updated = normalizeProject({ ...state.projects[index], ...patch, id: projectId, createdAt: state.projects[index].createdAt });
    const projects = [...state.projects];
    projects[index] = updated;
    await this.#write({ ...state, projects });
    return updated;
  }

  async setActiveProject(projectId) {
    const state = await this.read();
    if (!state.projects.some((item) => item.id === projectId)) throw new Error('Project not found');
    await this.#write({ ...state, activeProjectId: projectId });
    return this.getProject(projectId);
  }

  async removeProject(projectId) {
    const state = await this.read();
    const projects = state.projects.filter((item) => item.id !== projectId);
    if (projects.length === state.projects.length) throw new Error('Project not found');
    const activeProjectId = state.activeProjectId === projectId ? projects[0]?.id ?? null : state.activeProjectId;
    await this.#write({ ...state, projects, activeProjectId });
    return { removed: true, activeProjectId };
  }

  async updatePreferences(patch) {
    const state = await this.read();
    const preferences = { ...state.preferences, ...patch };
    await this.#write({ ...state, preferences });
    return preferences;
  }

  async #write(state) {
    const normalized = normalizeState(state);
    const operation = this.writeQueue.then(async () => {
      await mkdir(path.dirname(this.filePath), { recursive: true });
      const temporary = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(temporary, `${JSON.stringify(normalized, null, 2)}\n`, { mode: 0o600 });
      await rename(temporary, this.filePath);
      return normalized;
    });
    this.writeQueue = operation.catch(() => undefined);
    return operation;
  }
}

export async function validateLocalRepositoryRoot(inputPath) {
  if (typeof inputPath !== 'string' || !inputPath.trim()) throw new TypeError('Local repository path is required');
  const requested = path.resolve(inputPath.trim());
  const resolved = await realpath(requested).catch(() => null);
  if (!resolved) throw new Error('Local path does not exist');
  const info = await stat(resolved);
  if (!info.isDirectory()) throw new Error('Local repository path must be a directory');
  if (resolved === path.parse(resolved).root) throw new Error('Filesystem root cannot be connected as a project');
  if (BLOCKED_LOCAL_ROOTS.some((blocked) => resolved === blocked || resolved.startsWith(`${blocked}${path.sep}`))) {
    throw new Error('This operating-system directory cannot be audited');
  }
  return resolved;
}

export function normalizeProject(input) {
  if (!input || typeof input !== 'object') throw new TypeError('Project must be an object');
  const kind = input.kind ?? (input.repository ? 'github' : 'local');
  if (!['local', 'github'].includes(kind)) throw new TypeError('Project kind must be local or github');
  const now = new Date().toISOString();
  const base = {
    id: required(input.id ?? `PRJ-${randomUUID()}`, 'project.id'),
    name: required(input.name ?? input.displayName ?? input.repository ?? path.basename(input.rootPath ?? 'project'), 'project.name'),
    kind,
    vertical: input.vertical === 'general' ? 'general' : 'commerce',
    mode: ['read_only_audit', 'draft_pr', 'controlled_autonomy'].includes(input.mode) ? input.mode : 'read_only_audit',
    branchStrategy: ['selected_branch', 'default_branch'].includes(input.branchStrategy) ? input.branchStrategy : 'selected_branch',
    createAgentBranch: input.createAgentBranch !== false,
    enabledSkills: normalizeSkillIds(input.enabledSkills, DEFAULT_SKILL_PACK_IDS),
    releaseGates: normalizeReleaseGates(input.releaseGates),
    createdAt: input.createdAt ?? now,
    updatedAt: now
  };
  if (kind === 'local') {
    base.rootPath = path.resolve(required(input.rootPath, 'project.rootPath'));
    base.ref = required(input.ref ?? 'HEAD', 'project.ref');
    base.targetBranch = input.targetBranch ? required(input.targetBranch, 'project.targetBranch') : (base.ref === 'HEAD' ? null : base.ref.replace(/^origin\//, ''));
    base.snapshotMode = ['working_tree', 'committed_ref'].includes(input.snapshotMode) ? input.snapshotMode : 'working_tree';
  } else {
    base.repository = normalizeRepository(input.repository);
    base.ref = required(input.ref ?? 'main', 'project.ref');
    base.targetBranch = required(input.targetBranch ?? base.ref, 'project.targetBranch');
    base.snapshotMode = 'committed_ref';
    base.authMode = ['session_token', 'environment_token', 'github_app'].includes(input.authMode) ? input.authMode : 'session_token';
    base.installationId = input.installationId ? String(input.installationId) : null;
  }
  return base;
}

function normalizeState(input) {
  const state = input && typeof input === 'object' ? input : {};
  const projects = Array.isArray(state.projects) ? state.projects.map(normalizeProject) : [];
  const activeProjectId = projects.some((item) => item.id === state.activeProjectId) ? state.activeProjectId : projects[0]?.id ?? null;
  return {
    schemaVersion: 1,
    activeProjectId,
    projects,
    preferences: {
      locale: typeof state.preferences?.locale === 'string' ? state.preferences.locale : 'tr-TR',
      autoRefreshSeconds: number(state.preferences?.autoRefreshSeconds, 30),
      theme: ['light','dark','system'].includes(state.preferences?.theme) ? state.preferences.theme : 'system'
    }
  };
}

function normalizeReleaseGates(value = {}) {
  return {
    openP0Allowed: number(value.openP0Allowed, 0),
    openP1Allowed: number(value.openP1Allowed, 0),
    criticalJourneyPassRate: number(value.criticalJourneyPassRate, 100),
    minimumOverallScore: number(value.minimumOverallScore, 85),
    minimumSecurityScore: number(value.minimumSecurityScore, 90),
    minimumTestingScore: number(value.minimumTestingScore, 85),
    automaticMerge: value.automaticMerge === true,
    humanApprovalForProtectedDomains: value.humanApprovalForProtectedDomains !== false
  };
}

function normalizeRepository(value) {
  const raw = required(value, 'project.repository').replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/^\/+|\/+$/g, '');
  const parts = raw.split('/');
  if (parts.length !== 2 || parts.some((part) => !/^[A-Za-z0-9_.-]+$/.test(part))) throw new TypeError('GitHub repository must use owner/name format');
  return parts.join('/');
}

function required(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${label} must be a non-empty string`);
  return value.trim();
}

function unique(values) {
  return [...new Set((Array.isArray(values) ? values : []).filter((value) => typeof value === 'string' && value.trim()).map((value) => value.trim()))];
}

function number(value, fallback) {
  const parsed = Number(value ?? fallback);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return parsed;
}
