import { cp, lstat, mkdir, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const MAX_SKILL_FILE_BYTES = 512_000;
const MAX_SKILL_PACK_BYTES = 2_000_000;
const ALLOWED_SKILL_EXTENSIONS = new Set(['.md', '.json', '.txt', '.yaml', '.yml']);
const SOURCE_PRIORITY = Object.freeze({ builtin: 10, platform: 20, claude_project: 30, devcourt_project: 40 });

export class SkillPackRegistry {
  constructor({ appRoot, platformHome }) {
    this.appRoot = path.resolve(appRoot);
    this.platformHome = path.resolve(platformHome);
  }

  async catalog({ projectRoot = null, enabledSkillIds = [] } = {}) {
    const roots = [
      { source: 'builtin', root: path.join(this.appRoot, 'skills', 'builtin') },
      { source: 'platform', root: path.join(this.platformHome, 'skills') }
    ];
    if (projectRoot) {
      roots.push(
        { source: 'claude_project', root: path.join(path.resolve(projectRoot), '.claude', 'skills') },
        { source: 'devcourt_project', root: path.join(path.resolve(projectRoot), '.devcourt', 'skills') }
      );
    }

    const byId = new Map();
    for (const location of roots) {
      const packs = await loadPacksFromRoot(location.root, location.source);
      for (const pack of packs) {
        const previous = byId.get(pack.id);
        if (!previous || SOURCE_PRIORITY[pack.source] >= SOURCE_PRIORITY[previous.source]) byId.set(pack.id, pack);
      }
    }
    const enabled = new Set(enabledSkillIds);
    return [...byId.values()]
      .map((pack) => ({ ...pack, enabled: enabled.has(pack.id) }))
      .sort((a, b) => a.category.localeCompare(b.category) || a.displayName.localeCompare(b.displayName));
  }

  async get(skillId, options = {}) {
    const catalog = await this.catalog(options);
    return catalog.find((item) => item.id === skillId) ?? null;
  }

  async installFromDirectory(sourceDirectory) {
    const source = await validateSkillDirectory(sourceDirectory);
    const pack = await loadPack(source, 'platform');
    if (!pack) throw new Error('SKILL.md was not found in the selected directory');
    const destination = path.join(this.platformHome, 'skills', pack.id);
    await mkdir(path.dirname(destination), { recursive: true });
    await copySkillDirectory(source, destination);
    const installed = await loadPack(destination, 'platform');
    return { ...installed, installationId: `SKI-${randomUUID()}` };
  }

  async exportClaudeCompatible(skillId, destinationRoot, options = {}) {
    const pack = await this.get(skillId, options);
    if (!pack) throw new Error('Skill pack not found');
    const destination = path.join(path.resolve(destinationRoot), '.claude', 'skills', pack.id);
    await mkdir(destination, { recursive: true });
    await writeFile(path.join(destination, 'SKILL.md'), pack.instructions, 'utf8');
    if (pack.manifest) await writeFile(path.join(destination, 'devcourt.json'), `${JSON.stringify(pack.manifest, null, 2)}\n`, 'utf8');
    return { destination, skillId: pack.id };
  }
}

export async function loadPacksFromRoot(root, source = 'platform') {
  const info = await stat(root).catch(() => null);
  if (!info?.isDirectory()) return [];
  const entries = await readdir(root, { withFileTypes: true });
  const packs = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const pack = await loadPack(path.join(root, entry.name), source).catch(() => null);
    if (pack) packs.push(pack);
  }
  return packs;
}

export async function loadPack(directory, source = 'platform') {
  const skillPath = path.join(directory, 'SKILL.md');
  const info = await stat(skillPath).catch(() => null);
  if (!info?.isFile() || info.size > MAX_SKILL_FILE_BYTES) return null;
  const instructions = await readFile(skillPath, 'utf8');
  const frontmatter = parseFrontmatter(instructions);
  const manifestPath = path.join(directory, 'devcourt.json');
  const rawManifest = await readJsonOptional(manifestPath);
  const id = normalizeId(rawManifest?.id ?? frontmatter.name ?? path.basename(directory));
  const displayName = string(rawManifest?.displayName ?? heading(instructions) ?? id);
  const description = string(frontmatter.description ?? rawManifest?.description ?? `${displayName} skill pack`);
  const version = string(rawManifest?.version ?? frontmatter.version ?? '1.0.0');
  const category = normalizeId(rawManifest?.category ?? frontmatter.category ?? 'custom');
  const modes = unique(rawManifest?.modes ?? ['audit', 'advisory']);
  const manifest = normalizeManifest({ ...rawManifest, id, displayName, description, version, category, modes });
  return {
    id, displayName, description, version, category, modes,
    source, sourcePriority: SOURCE_PRIORITY[source] ?? 0,
    path: path.resolve(directory), instructions, manifest,
    compatibleWithClaudeCode: rawManifest?.compatibleWithClaudeCode !== false,
    risk: manifest.risk, domains: manifest.domains, capabilities: manifest.capabilities,
    tools: manifest.agent, tags: manifest.tags
  };
}

export function parseFrontmatter(markdown) {
  const match = String(markdown).match(/^---\s*\n([\s\S]*?)\n---\s*(?:\n|$)/);
  if (!match) return {};
  const result = {};
  for (const line of match[1].split('\n')) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const index = line.indexOf(':');
    if (index < 1) continue;
    const key = line.slice(0, index).trim();
    const raw = line.slice(index + 1).trim();
    result[key] = parseScalar(raw);
  }
  return result;
}

function normalizeManifest(value) {
  const agent = value.agent && typeof value.agent === 'object' ? value.agent : {};
  return {
    schemaVersion: Number(value.schemaVersion ?? 1),
    id: normalizeId(value.id), displayName: string(value.displayName), description: string(value.description),
    version: string(value.version ?? '1.0.0'), category: normalizeId(value.category ?? 'custom'),
    modes: unique(value.modes).filter((mode) => ['audit', 'advisory', 'fix'].includes(mode)),
    risk: ['low', 'medium', 'high', 'critical'].includes(value.risk) ? value.risk : 'medium',
    domains: unique(value.domains), capabilities: unique(value.capabilities), outputs: unique(value.outputs), tags: unique(value.tags),
    compatibleWithClaudeCode: value.compatibleWithClaudeCode !== false,
    agent: {
      role: string(agent.role ?? 'specialist'), auditTools: unique(agent.auditTools ?? ['Read', 'Glob', 'Grep']),
      fixTools: unique(agent.fixTools ?? ['Read', 'Edit', 'Write', 'Glob', 'Grep']),
      maxTurns: boundedNumber(agent.maxTurns, 1, 40, 10), effort: ['low', 'medium', 'high', 'xhigh', 'max'].includes(agent.effort) ? agent.effort : 'high'
    }
  };
}

async function validateSkillDirectory(input) {
  if (typeof input !== 'string' || !input.trim()) throw new TypeError('Skill directory is required');
  const resolved = await realpath(path.resolve(input.trim())).catch(() => null);
  if (!resolved) throw new Error('Skill directory does not exist');
  const info = await stat(resolved);
  if (!info.isDirectory()) throw new Error('Skill source must be a directory');
  return resolved;
}

async function copySkillDirectory(source, destination) {
  let total = 0;
  await cp(source, destination, {
    recursive: true, force: true, filter: async (entry) => {
      const info = await lstat(entry);
      if (info.isSymbolicLink()) return false;
      if (info.isDirectory()) return true;
      const extension = path.extname(entry).toLowerCase();
      if (!ALLOWED_SKILL_EXTENSIONS.has(extension)) return false;
      if (info.size > MAX_SKILL_FILE_BYTES) throw new Error(`Skill file exceeds limit: ${path.basename(entry)}`);
      total += info.size;
      if (total > MAX_SKILL_PACK_BYTES) throw new Error('Skill pack exceeds 2 MB limit');
      return true;
    }
  });
}

async function readJsonOptional(filePath) {
  try { return JSON.parse(await readFile(filePath, 'utf8')); }
  catch (error) { if (error?.code === 'ENOENT') return null; throw new Error(`Invalid skill manifest: ${error.message}`); }
}

function heading(markdown) { return String(markdown).match(/^#\s+(.+)$/m)?.[1]?.trim() ?? null; }
function normalizeId(value) {
  const id = string(value).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!id || id.length > 80) throw new TypeError('Skill id must contain 1-80 lowercase letters, numbers or hyphens');
  return id;
}
function string(value) { if (typeof value !== 'string' || !value.trim()) return ''; return value.trim(); }
function unique(values) {
  if (typeof values === 'string') values = values.startsWith('[') ? parseScalar(values) : values.split(',');
  return [...new Set((Array.isArray(values) ? values : []).map((item) => String(item).trim()).filter(Boolean))];
}
function parseScalar(raw) {
  if (/^(true|false)$/i.test(raw)) return raw.toLowerCase() === 'true';
  if (/^-?\d+(?:\.\d+)?$/.test(raw)) return Number(raw);
  if (raw.startsWith('[') && raw.endsWith(']')) return raw.slice(1, -1).split(',').map((item) => item.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  return raw.replace(/^['"]|['"]$/g, '');
}
function boundedNumber(value, min, max, fallback) { const n = Number(value); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback; }

export function assessSkillPacks(report, packs, enabledSkillIds = []) {
  const enabled = new Set(enabledSkillIds);
  const dimensions = report?.scorecard?.dimensions ?? {};
  const findings = report?.findings ?? [];
  return (packs ?? []).map((pack) => {
    const related = findings.filter((finding) => pack.domains.includes(finding.domain));
    const scores = pack.domains.map((domain) => dimensions[domain]).filter(Number.isFinite);
    const score = scores.length ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length) : null;
    const critical = related.filter((item) => item.severity === 'critical').length;
    const high = related.filter((item) => item.severity === 'high').length;
    const isEnabled = enabled.has(pack.id);
    const status = !isEnabled ? 'disabled' : critical ? 'blocked' : high ? 'needs_attention' : Number.isFinite(score) && score < 85 ? 'improve' : Number.isFinite(score) ? 'healthy' : 'advisory_ready';
    return {
      id: pack.id, name: pack.displayName, displayName: pack.displayName, description: pack.description,
      version: pack.version, category: pack.category, provider: pack.source, source: pack.source,
      compatibleWithClaudeCode: pack.compatibleWithClaudeCode, modes: pack.modes, risk: pack.risk,
      domains: pack.domains, capabilities: pack.capabilities, enabled: isEnabled, score, status,
      findingCount: related.length, critical, high,
      evidenceFiles: [...new Set(related.map((item) => item.file).filter(Boolean))].slice(0, 10),
      findingCodes: [...new Set(related.map((item) => item.code))].slice(0, 30)
    };
  });
}
