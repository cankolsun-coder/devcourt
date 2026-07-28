import { access, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const oldRoot = path.resolve(process.argv[2] ?? '');
const newRoot = path.resolve(process.cwd());
if (!process.argv[2]) {
  console.error('Usage: npm run migrate:v0.2 -- /absolute/path/to/old/devcourt-folder');
  process.exitCode = 1;
} else {
  const sourceData = path.join(oldRoot, '.devcourt', 'data');
  const targetData = path.join(newRoot, 'platform-data', 'data');
  await access(sourceData).catch(() => { throw new Error(`Old data directory was not found: ${sourceData}`); });
  await mkdir(targetData, { recursive: true });
  for (const file of ['runs.json', 'evidence-ledger.jsonl', 'cases.json']) {
    const source = path.join(sourceData, file);
    const target = path.join(targetData, file);
    await access(source).then(() => cp(source, target, { force: false, errorOnExist: true })).catch((error) => {
      if (error?.code !== 'ENOENT' && error?.code !== 'EEXIST') throw error;
    });
  }
  const platformPath = path.join(newRoot, 'platform-data', 'platform.json');
  const existing = await readFile(platformPath, 'utf8').then(JSON.parse).catch(() => ({ schemaVersion: 1, activeProjectId: null, projects: [], preferences: { locale: 'tr-TR', autoRefreshSeconds: 30 } }));
  if (!existing.projects.some((project) => project.kind === 'local' && project.rootPath === oldRoot)) {
    const project = {
      id: 'PRJ-MIGRATED-V02', name: path.basename(oldRoot), kind: 'local', rootPath: oldRoot,
      vertical: 'general', mode: 'read_only_audit', enabledSkills: ['commerce','seo','crm','design','accessibility','security','testing','performance','debugging','operations'],
      releaseGates: { openP0Allowed: 0, openP1Allowed: 0, criticalJourneyPassRate: 100, minimumOverallScore: 85, minimumSecurityScore: 90, minimumTestingScore: 85, automaticMerge: false, humanApprovalForProtectedDomains: true },
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    existing.projects.push(project);
    existing.activeProjectId ||= project.id;
    await mkdir(path.dirname(platformPath), { recursive: true });
    await writeFile(platformPath, `${JSON.stringify(existing, null, 2)}\n`, { mode: 0o600 });
  }
  console.log(`DevCourt v0.2 data migration completed: ${targetData}`);
}
