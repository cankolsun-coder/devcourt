import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_IGNORES = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', 'reports', '.next', '.wrangler']);
const TEXT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.html', '.css', '.scss', '.md', '.yml', '.yaml', '.toml', '.sql']);
const MAX_TEXT_BYTES = 512_000;

export async function auditRepository(rootPath) {
  const root = path.resolve(rootPath);
  const files = [];
  const findings = [];
  await walk(root, root, files, findings);
  const relativeFiles = files.map((file) => path.relative(root, file).replaceAll('\\', '/'));

  if (!relativeFiles.includes('README.md')) {
    findings.push(finding('PROJECT_README_MISSING', 'medium', 'Project does not contain README.md.', null));
  }

  if (!relativeFiles.some((file) => /^tests?\//.test(file) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(file))) {
    findings.push(finding('TESTS_NOT_FOUND', 'high', 'No test files were detected.', null));
  }

  if (!relativeFiles.some((file) => ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'].includes(file))) {
    findings.push(finding('LOCKFILE_MISSING', 'medium', 'No dependency lockfile was detected.', null));
  }

  return {
    root,
    generatedAt: new Date().toISOString(),
    scannedFiles: files.length,
    findings: findings.sort((a, b) => severityRank(b.severity) - severityRank(a.severity) || a.code.localeCompare(b.code)),
    summary: summarize(findings)
  };
}

async function walk(root, directory, files, findings) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (DEFAULT_IGNORES.has(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    const relative = path.relative(root, absolute).replaceAll('\\', '/');
    if (relative === '.devcourt/data' || relative.startsWith('.devcourt/data/')) continue;

    if (entry.isSymbolicLink()) {
      findings.push(finding('SYMLINK_SKIPPED', 'info', 'Symbolic link was skipped during audit.', relative));
      continue;
    }

    if (entry.isDirectory()) {
      await walk(root, absolute, files, findings);
      continue;
    }

    if (!entry.isFile()) continue;
    files.push(absolute);

    if (/^\.env(?:\.|$)/.test(entry.name) && entry.name !== '.env.example') {
      findings.push(finding('ENV_FILE_PRESENT', 'critical', 'Environment file may contain secrets and must not be committed.', relative));
    }

    const stats = await lstat(absolute);
    if (stats.size > MAX_TEXT_BYTES || !TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;

    let content;
    try {
      content = await readFile(absolute, 'utf8');
    } catch {
      continue;
    }

    scanText(relative, content, findings);
  }
}

function scanText(file, content, findings) {
  const checks = [
    { regex: new RegExp('\\b' + 'TO' + 'DO' + '\\b', 'g'), code: 'TO' + 'DO_PRESENT', severity: 'low', message: 'TO' + 'DO marker found.' },
    { regex: new RegExp('\\b' + 'FIX' + 'ME' + '\\b', 'g'), code: 'FIX' + 'ME_PRESENT', severity: 'medium', message: 'FIX' + 'ME marker found.' },
    { regex: new RegExp('lorem' + ' ipsum', 'gi'), code: 'PLACEHOLDER_COPY', severity: 'medium', message: 'Placeholder copy found.' },
    { regex: /(?:sk_live|rk_live|ghp_|github_pat_)[A-Za-z0-9_\-]{12,}/g, code: 'SECRET_PATTERN', severity: 'critical', message: 'Potential secret token pattern found.' },
    { regex: /console\.log\s*\(/g, code: 'CONSOLE_LOG', severity: 'low', message: 'console.log found in source.' }
  ];

  for (const check of checks) {
    if (check.code === 'CONSOLE_LOG' && /^(bin|scripts|tests)\//.test(file)) continue;
    const matches = [...content.matchAll(check.regex)];
    for (const match of matches.slice(0, 5)) {
      findings.push(finding(check.code, check.severity, check.message, file, lineNumber(content, match.index ?? 0)));
    }
  }
}

function finding(code, severity, message, file, line = null) {
  return { id: `${code}:${file ?? 'project'}:${line ?? 0}`, code, severity, status: 'open', message, file, line };
}

function lineNumber(content, index) {
  return content.slice(0, index).split('\n').length;
}

function severityRank(severity) {
  return { info: 0, low: 1, medium: 2, high: 3, critical: 4 }[severity] ?? 0;
}

function summarize(findings) {
  const counts = { info: 0, low: 0, medium: 0, high: 0, critical: 0 };
  for (const item of findings) counts[item.severity] += 1;
  return {
    total: findings.length,
    ...counts,
    releaseBlocked: counts.critical > 0 || counts.high > 0
  };
}
