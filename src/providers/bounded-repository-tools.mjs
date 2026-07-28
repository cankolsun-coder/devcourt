import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const MAX_READ_BYTES = 300_000;
const MAX_WRITE_BYTES = 500_000;
const MAX_TOOL_RESULT_BYTES = 80_000;
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', '.next', '.wrangler', 'platform-data', '.devcourt-agent']);

export function buildRepositoryTools() {
  return [
    tool('list_files', 'List safe repository files under a relative directory.', {
      type: 'object', additionalProperties: false,
      properties: { directory: { type: 'string' }, maxDepth: { type: 'integer', minimum: 1, maximum: 8 }, limit: { type: 'integer', minimum: 1, maximum: 500 } }
    }),
    tool('read_file', 'Read a UTF-8 text file or a bounded line range.', {
      type: 'object', additionalProperties: false, required: ['path'],
      properties: { path: { type: 'string' }, startLine: { type: 'integer', minimum: 1 }, endLine: { type: 'integer', minimum: 1 } }
    }),
    tool('search_text', 'Search text in safe repository files.', {
      type: 'object', additionalProperties: false, required: ['query'],
      properties: { query: { type: 'string' }, directory: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 200 } }
    }),
    tool('replace_in_file', 'Replace an exact text fragment in an existing file. Use expectedReplacements to prevent ambiguous changes.', {
      type: 'object', additionalProperties: false, required: ['path', 'oldText', 'newText'],
      properties: {
        path: { type: 'string' }, oldText: { type: 'string' }, newText: { type: 'string' }, expectedReplacements: { type: 'integer', minimum: 1, maximum: 20 }
      }
    }),
    tool('write_file', 'Create a new UTF-8 text file, or fully replace an existing small text file when necessary.', {
      type: 'object', additionalProperties: false, required: ['path', 'content'],
      properties: { path: { type: 'string' }, content: { type: 'string' }, overwrite: { type: 'boolean' } }
    })
  ];
}

export async function executeRepositoryTool(root, name, args) {
  const resolvedRoot = path.resolve(root);
  if (name === 'list_files') return listFiles(resolvedRoot, args);
  if (name === 'read_file') return readTextFile(resolvedRoot, args);
  if (name === 'search_text') return searchText(resolvedRoot, args);
  if (name === 'replace_in_file') return replaceInFile(resolvedRoot, args);
  if (name === 'write_file') return writeTextFile(resolvedRoot, args);
  throw new Error(`Unsupported tool: ${name}`);
}

export function normalizeToolArguments(value) {
  if (value && typeof value === 'object') return value;
  try { return JSON.parse(String(value ?? '{}')); } catch { return {}; }
}

export function redactToolArguments(name, args) {
  if (name === 'write_file') return { ...args, content: `[${Buffer.byteLength(String(args?.content ?? ''))} bytes]` };
  if (name === 'replace_in_file') return {
    ...args,
    oldText: `[${Buffer.byteLength(String(args?.oldText ?? ''))} bytes]`,
    newText: `[${Buffer.byteLength(String(args?.newText ?? ''))} bytes]`
  };
  return args;
}

export function truncateToolResult(value, limit = MAX_TOOL_RESULT_BYTES) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > limit ? `${text.slice(0, limit)}\n[truncated]` : text;
}

function tool(name, description, parameters) {
  return { type: 'function', function: { name, description, parameters } };
}

async function listFiles(root, { directory = '.', maxDepth = 4, limit = 200 } = {}) {
  const start = safePath(root, directory || '.');
  const info = await stat(start);
  if (!info.isDirectory()) throw new Error('directory is not a folder');
  const files = [];
  await walk(root, start, 0, Math.max(1, Math.min(8, Number(maxDepth) || 4)), files, Math.max(1, Math.min(500, Number(limit) || 200)));
  return { ok: true, files };
}

async function walk(root, directory, depth, maxDepth, result, limit) {
  if (result.length >= limit || depth > maxDepth) return;
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (result.length >= limit) break;
    if (SKIP_DIRS.has(entry.name) || isSensitiveName(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    const relative = path.relative(root, absolute).replaceAll('\\', '/');
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (depth < maxDepth) await walk(root, absolute, depth + 1, maxDepth, result, limit);
      continue;
    }
    if (!entry.isFile()) continue;
    const info = await stat(absolute);
    result.push({ path: relative, size: info.size });
  }
}

async function readTextFile(root, { path: filePath, startLine = 1, endLine = undefined }) {
  const absolute = safePath(root, filePath);
  const info = await stat(absolute);
  if (!info.isFile()) throw new Error('path is not a file');
  if (info.size > MAX_READ_BYTES) throw new Error(`file exceeds read limit (${MAX_READ_BYTES} bytes)`);
  const text = await readFile(absolute, 'utf8');
  const lines = text.split('\n');
  const start = Math.max(1, Number(startLine) || 1);
  const end = Math.min(lines.length, Number(endLine) || Math.min(lines.length, start + 399));
  return { ok: true, path: normalizeRelative(filePath), startLine: start, endLine: end, totalLines: lines.length, content: lines.slice(start - 1, end).join('\n') };
}

async function searchText(root, { query, directory = '.', limit = 100 }) {
  const needle = String(query ?? '');
  if (!needle || needle.length > 500) throw new Error('query must contain 1-500 characters');
  const listed = await listFiles(root, { directory, maxDepth: 8, limit: 500 });
  const results = [];
  for (const file of listed.files) {
    if (results.length >= limit || file.size > MAX_READ_BYTES || !looksText(file.path)) continue;
    let text;
    try { text = await readFile(safePath(root, file.path), 'utf8'); } catch { continue; }
    const lines = text.split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      if (lines[index].includes(needle)) {
        results.push({ path: file.path, line: index + 1, preview: lines[index].trim().slice(0, 500) });
        if (results.length >= limit) break;
      }
    }
  }
  return { ok: true, query: needle, results };
}

async function replaceInFile(root, { path: filePath, oldText, newText, expectedReplacements = 1 }) {
  const absolute = safePath(root, filePath);
  const info = await stat(absolute);
  if (!info.isFile()) throw new Error('path is not a file');
  if (info.size > MAX_WRITE_BYTES) throw new Error(`file exceeds write limit (${MAX_WRITE_BYTES} bytes)`);
  const before = await readFile(absolute, 'utf8');
  const oldValue = String(oldText ?? '');
  const newValue = String(newText ?? '');
  if (!oldValue) throw new Error('oldText cannot be empty');
  const count = countOccurrences(before, oldValue);
  const expected = Math.max(1, Math.min(20, Number(expectedReplacements) || 1));
  if (count !== expected) throw new Error(`expected ${expected} replacement(s), found ${count}`);
  const after = before.split(oldValue).join(newValue);
  if (Buffer.byteLength(after, 'utf8') > MAX_WRITE_BYTES) throw new Error('result exceeds write limit');
  await writeFile(absolute, after, 'utf8');
  return { ok: true, path: normalizeRelative(filePath), replacements: count, bytesBefore: Buffer.byteLength(before), bytesAfter: Buffer.byteLength(after) };
}

async function writeTextFile(root, { path: filePath, content, overwrite = false }) {
  const absolute = safePath(root, filePath);
  const value = String(content ?? '');
  if (Buffer.byteLength(value, 'utf8') > MAX_WRITE_BYTES) throw new Error(`content exceeds write limit (${MAX_WRITE_BYTES} bytes)`);
  await mkdir(path.dirname(absolute), { recursive: true });
  let exists = false;
  try { exists = (await stat(absolute)).isFile(); } catch {}
  if (exists && overwrite !== true) throw new Error('file exists; use replace_in_file or set overwrite=true');
  await writeFile(absolute, value, { encoding: 'utf8', flag: overwrite ? 'w' : 'wx' });
  return { ok: true, path: normalizeRelative(filePath), created: !exists, overwritten: exists, bytes: Buffer.byteLength(value) };
}

function safePath(root, relativePath) {
  const normalized = normalizeRelative(relativePath);
  if (!normalized || normalized === '.') return root;
  const parts = normalized.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || SKIP_DIRS.has(part) || isSensitiveName(part))) throw new Error('path is not allowed');
  const absolute = path.resolve(root, ...parts);
  if (absolute !== root && !absolute.startsWith(`${root}${path.sep}`)) throw new Error('path escapes workspace');
  return absolute;
}

function normalizeRelative(value) {
  return String(value ?? '.').trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/^\/+/, '') || '.';
}

function isSensitiveName(name) {
  return /^\.env(?:\.|$)/i.test(name) || /\.(?:pem|key|p12|pfx)$/i.test(name) || name === '.devcourt-sandbox.json';
}

function looksText(file) {
  return !/\.(?:png|jpe?g|gif|webp|avif|ico|pdf|zip|gz|tar|woff2?|ttf|otf|mp4|mov|mp3|wav|wasm|sqlite|db)$/i.test(file);
}

function countOccurrences(text, needle) {
  let count = 0;
  let index = 0;
  while ((index = text.indexOf(needle, index)) !== -1) {
    count += 1;
    index += needle.length;
  }
  return count;
}
