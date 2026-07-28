export function formatAuditReport(report) {
  const lines = [
    'DevCourt Repository Audit',
    `Project: ${report.project?.displayName ?? 'Unknown'}`,
    `Root: ${report.root}`,
    `Fingerprint: ${report.fingerprint ?? 'n/a'}`,
    `Scanned files: ${report.scannedFiles}`,
    `Score: ${report.scorecard?.overall ?? 'n/a'}/100`,
    `Findings: ${report.summary.total} (critical ${report.summary.critical}, high ${report.summary.high}, medium ${report.summary.medium}, low ${report.summary.low})`,
    `Release blocked: ${report.summary.releaseBlocked ? 'YES' : 'NO'}`,
    ''
  ];

  for (const item of report.findings.slice(0, 50)) {
    const location = item.file ? ` ${item.file}${item.line ? `:${item.line}` : ''}` : '';
    lines.push(`[${item.severity.toUpperCase()}][${item.domain ?? 'quality'}] ${item.code}${location} — ${item.message}`);
  }

  if (report.findings.length > 50) lines.push(`... ${report.findings.length - 50} additional finding(s)`);
  return lines.join('\n');
}

export function formatAuditRun(run) {
  const lines = [
    formatAuditReport(run.report),
    '',
    'DevCourt Court Summary',
    `Run: ${run.id}`,
    `Disposition: ${run.verdict.status.toUpperCase()}`,
    `Release recommendation: ${run.verdict.releaseRecommendation.toUpperCase()}`,
    `Backlog: ${run.backlog.length} task(s) — P0 ${run.verdict.openP0}, P1 ${run.verdict.openP1}`,
    `Evidence ledger: ${run.evidenceLedger.valid ? 'VALID' : 'INVALID'} (${run.evidenceLedger.entries} entries)`,
    `Statement: ${run.verdict.statement}`
  ];
  return lines.join('\n');
}

export function formatVerdict(verdict) {
  const lines = [
    `DevCourt Verdict: ${verdict.status.toUpperCase()}`,
    `Release allowed: ${verdict.releaseAllowed ? 'YES' : 'NO'}`,
    `Human approval required: ${verdict.humanApprovalRequired ? 'YES' : 'NO'}`
  ];

  for (const reason of verdict.reasons) lines.push(`BLOCKER ${reason.code}: ${reason.message}`);
  for (const note of verdict.notes) lines.push(`NOTE ${note.code}: ${note.message}`);
  return lines.join('\n');
}
