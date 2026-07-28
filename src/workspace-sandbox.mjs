import { cp, lstat, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { sha256 } from './hash.mjs';
import { buildFileDiff, buildPatch } from './diff-engine.mjs';

const SKIP_DIRS = new Set(['.git','node_modules','dist','build','coverage','.next','.wrangler','platform-data','.devcourt-agent']);
const MAX_FILES = 20_000;
const MAX_TOTAL_BYTES = 1_500_000_000;
const MAX_SINGLE_FILE = 100_000_000;

export async function createIsolatedWorkspace({ sourceRoot, workspacesRoot, caseId, keep = true }) {
  const source = path.resolve(sourceRoot); const sourceInfo = await stat(source);
  if (!sourceInfo.isDirectory()) throw new Error('Sandbox source must be a directory');
  const workspaceId = `WS-${randomUUID()}`;
  const rootPath = path.join(path.resolve(workspacesRoot), `${safe(caseId)}-${workspaceId.slice(3, 11)}`);
  await mkdir(rootPath, { recursive: true });
  let files = 0; let bytes = 0;
  await cp(source, rootPath, {
    recursive: true, force: true, preserveTimestamps: false,
    filter: async (entry) => {
      const relative = path.relative(source, entry).replaceAll('\\','/');
      if (!relative) return true;
      const parts = relative.split('/');
      if (parts.some((part) => SKIP_DIRS.has(part))) return false;
      if (parts[0] === '.devcourt' && parts[1] === 'data') return false;
      const base = path.basename(entry);
      if (/^\.env(?:\.|$)/.test(base) && base !== '.env.example') return false;
      if (/\.(?:pem|key|p12|pfx)$/i.test(base)) return false;
      const info = await lstat(entry);
      if (info.isSymbolicLink()) return false;
      if (info.isDirectory()) return true;
      if (!info.isFile()) return false;
      files += 1; bytes += info.size;
      if (files > MAX_FILES) throw new Error(`Sandbox file limit exceeded (${MAX_FILES})`);
      if (info.size > MAX_SINGLE_FILE) throw new Error(`Sandbox single-file limit exceeded: ${relative}`);
      if (bytes > MAX_TOTAL_BYTES) throw new Error('Sandbox size limit exceeded');
      return true;
    }
  });
  const baseline = await snapshotFiles(rootPath);
  await writeFile(path.join(rootPath, '.devcourt-sandbox.json'), `${JSON.stringify({ schemaVersion:1, workspaceId, caseId, sourceRoot:source, createdAt:new Date().toISOString(), files, bytes, keep }, null, 2)}\n`, { mode:0o600 });
  return {
    id: workspaceId, rootPath, sourceRoot: source, fileCount: files, totalBytes: bytes, baseline,
    async changes() { return compareSnapshot(rootPath, baseline); },
    async diff({ maxFiles = 40, maxBytesPerFile = 180_000 } = {}) {
      const changes = await compareSnapshot(rootPath, baseline);
      const details = [];
      for (const relative of changes.files.slice(0, maxFiles)) {
        const beforePath = path.join(source, relative);
        const afterPath = path.join(rootPath, relative);
        const beforeExists = await stat(beforePath).then((info) => info.isFile()).catch(() => false);
        const afterExists = await stat(afterPath).then((info) => info.isFile()).catch(() => false);
        const before = beforeExists ? String(await readFile(beforePath).catch(() => ''), 'utf8').slice(0, maxBytesPerFile) : '';
        const after = afterExists ? String(await readFile(afterPath).catch(() => ''), 'utf8').slice(0, maxBytesPerFile) : '';
        const status = changes.added.includes(relative) ? 'added' : changes.deleted.includes(relative) ? 'deleted' : 'modified';
        details.push({ ...buildFileDiff({ path: relative, before, after, status }), before, after });
      }
      return { ...changes, files: details, patch: buildPatch(details) };
    },
    async cleanup() { await rm(rootPath, { recursive: true, force: true }); }
  };
}

export async function runVerificationCommands(rootPath, commands, { timeoutMs = 8 * 60_000 } = {}) {
  const results = [];
  for (const command of commands) {
    const [binary, ...args] = splitCommand(command);
    const result = await run(binary, args, { cwd: rootPath, timeoutMs, maxOutputBytes: 4_000_000 });
    results.push({ command, ...result });
    if (!result.success) break;
  }
  return results;
}

export async function detectVerificationCommands(rootPath) {
  const packagePath = path.join(rootPath, 'package.json');
  try {
    const payload = JSON.parse(await readFile(packagePath, 'utf8')); const scripts = payload.scripts ?? {};
    return ['test','typecheck','lint','build'].filter((name) => typeof scripts[name] === 'string').map((name) => `npm run ${name}`);
  } catch { return []; }
}

export async function snapshotFiles(rootPath) {
  const root = path.resolve(rootPath); const result = new Map();
  await walk(root, root, result); return result;
}

export async function compareSnapshot(rootPath, baseline) {
  const current = await snapshotFiles(rootPath); const changed = []; const added = []; const deleted = [];
  for (const [file, hash] of current) {
    if (!baseline.has(file)) added.push(file); else if (baseline.get(file) !== hash) changed.push(file);
  }
  for (const file of baseline.keys()) if (!current.has(file)) deleted.push(file);
  const files = [...new Set([...changed,...added,...deleted])].filter((file) => file !== '.devcourt-sandbox.json' && !file.startsWith('.devcourt-agent/')).sort();
  return { files, changed, added, deleted, count: files.length };
}

async function walk(root, directory, result) {
  const entries = await readdir(directory, { withFileTypes:true });
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const absolute = path.join(directory, entry.name); const relative = path.relative(root, absolute).replaceAll('\\','/');
    if (relative === '.devcourt-sandbox.json') continue;
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) { await walk(root, absolute, result); continue; }
    if (!entry.isFile()) continue;
    const info = await stat(absolute);
    if (info.size > MAX_SINGLE_FILE) { result.set(relative, `large:${info.size}:${info.mtimeMs}`); continue; }
    const content = await readFile(absolute); result.set(relative, sha256(content.toString('base64')));
  }
}

function run(binary, args, { cwd, timeoutMs, maxOutputBytes }) {
  return new Promise((resolve) => {
    const started = Date.now(); const child = spawn(binary, args, { cwd, env: { ...process.env, CI:'1' }, stdio:['ignore','pipe','pipe'] });
    let stdout=''; let stderr=''; let bytes=0; let timedOut=false; let oversized=false;
    const collect=(target)=>(chunk)=>{ bytes+=chunk.length; if(bytes>maxOutputBytes){oversized=true;child.kill('SIGTERM');return;} if(target==='out')stdout+=chunk;else stderr+=chunk; };
    child.stdout.on('data',collect('out')); child.stderr.on('data',collect('err'));
    const timer=setTimeout(()=>{timedOut=true;child.kill('SIGTERM');setTimeout(()=>child.kill('SIGKILL'),2000).unref();},timeoutMs);
    child.on('error',(error)=>{clearTimeout(timer);resolve({success:false,exitCode:null,durationMs:Date.now()-started,stdout,stderr:`${stderr}\n${error.message}`.trim(),timedOut,oversized});});
    child.on('close',(exitCode)=>{clearTimeout(timer);resolve({success:exitCode===0&&!timedOut&&!oversized,exitCode,durationMs:Date.now()-started,stdout:String(stdout).slice(-200000),stderr:String(stderr).slice(-200000),timedOut,oversized});});
  });
}
function splitCommand(command) {
  const allowed=/^(npm run (?:test|typecheck|lint|build)|npm test)$/;
  if(!allowed.test(command)) throw new Error(`Verification command is not allowlisted: ${command}`);
  return command.split(' ');
}
function safe(value){return String(value??'case').replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,80);}
