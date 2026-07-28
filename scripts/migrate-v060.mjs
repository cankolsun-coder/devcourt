import { access, cp, mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const sourceRoot = process.argv[2] ? path.resolve(process.argv[2]) : null;
const targetRoot = path.resolve(process.cwd());

if (!sourceRoot) {
  console.error('Usage: npm run migrate:v0.6 -- /absolute/path/to/devcourt-v0.6.0');
  process.exitCode = 1;
} else {
  const sourceHome = path.join(sourceRoot, 'platform-data');
  const targetHome = path.join(targetRoot, 'platform-data');
  await access(sourceHome).catch(() => { throw new Error(`Source platform-data not found: ${sourceHome}`); });
  await mkdir(path.join(targetHome, 'data'), { recursive: true });
  await ensureTargetIsSafe(targetHome);

  const files = [
    'platform.json',
    'data/runs.json', 'data/cases.json', 'data/evidence-ledger.jsonl',
    'data/advisories.json', 'data/fix-proposals.json', 'data/automations.json',
    'data/automation-runs.json', 'data/provider-settings.json', 'data/ai-usage.json', 'data/jobs.json'
  ];
  const copied = [];
  for (const relative of files) {
    const source = path.join(sourceHome, relative);
    const target = path.join(targetHome, relative);
    try {
      await access(source);
      await mkdir(path.dirname(target), { recursive: true });
      await cp(source, target, { force: false, errorOnExist: true });
      copied.push(relative);
    } catch (error) {
      if (!['ENOENT', 'EEXIST'].includes(error?.code)) throw error;
    }
  }

  const skillSource = path.join(sourceHome, 'skills');
  try {
    await access(skillSource);
    await cp(skillSource, path.join(targetHome, 'skills'), { recursive: true, force: false, errorOnExist: true });
    copied.push('skills/');
  } catch (error) {
    if (!['ENOENT', 'EEXIST'].includes(error?.code)) throw error;
  }

  console.log(`Migration completed from ${sourceRoot}`);
  console.log(copied.length ? copied.map((item) => `COPIED ${item}`).join('\n') : 'No compatible persisted files were found.');
  console.log('Secrets and temporary workspaces were not migrated.');
}

async function ensureTargetIsSafe(targetHome) {
  const paths = [path.join(targetHome, 'platform.json'), path.join(targetHome, 'data')];
  for (const item of paths) {
    try {
      const info = await stat(item);
      if (info.isFile()) throw new Error(`Target already contains runtime data: ${item}`);
      if (info.isDirectory()) {
        const entries = (await readdir(item)).filter((name) => name !== '.gitkeep');
        if (entries.length) throw new Error(`Target data directory is not empty: ${item}`);
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }
}
