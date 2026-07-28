const TRANSITIONS = Object.freeze({
  proposed: new Set(['accepted', 'dismissed']),
  accepted: new Set(['in_progress', 'dismissed']),
  in_progress: new Set(['evidence_required', 'resolved', 'dismissed']),
  evidence_required: new Set(['in_progress', 'resolved', 'dismissed']),
  resolved: new Set([]),
  dismissed: new Set([])
});

export function canTransitionCase(from, to) {
  if (from === to) return true;
  return TRANSITIONS[from]?.has(to) === true;
}

export function nextCaseActions(courtCase = {}) {
  const status = courtCase.status ?? 'proposed';
  if (status === 'proposed') return ['accept', 'dismiss', 'controlled_fix'];
  if (status === 'accepted') return ['start', 'dismiss', 'controlled_fix'];
  if (status === 'in_progress') return ['request_evidence', 'resolve', 'dismiss', 'controlled_fix'];
  if (status === 'evidence_required') return ['resume', 'resolve', 'dismiss'];
  return [];
}

export function buildCaseTimeline(courtCase, ledgerEntries = [], jobs = [], fixes = []) {
  const caseId = courtCase?.id;
  const timeline = [];
  for (const entry of ledgerEntries) {
    if (entry.caseId !== caseId) continue;
    timeline.push({
      id: `ledger:${entry.id ?? `${entry.type}:${entry.at}`}`,
      at: entry.at,
      actor: entry.actor ?? 'system',
      type: entry.type,
      title: humanize(entry.type),
      message: summarizePayload(entry.payload),
      source: 'evidence-ledger'
    });
  }
  for (const job of jobs.filter((item) => item.caseId === caseId)) {
    for (const event of job.events ?? []) {
      timeline.push({
        id: `job:${job.id}:${event.id}`,
        at: event.at,
        actor: event.actor,
        type: `job.${event.stage}`,
        title: humanize(event.stage),
        message: event.message,
        source: 'job',
        jobId: job.id,
        data: event.data ?? null
      });
    }
  }
  for (const fix of fixes.filter((item) => item.courtCaseId === caseId)) {
    timeline.push({
      id: `fix:${fix.id}`,
      at: fix.completedAt ?? fix.startedAt ?? fix.createdAt,
      actor: fix.provider ?? 'devcourt',
      type: 'fix.proposal',
      title: 'Kontrollü düzeltme önerisi',
      message: `${fix.status ?? 'unknown'} · ${(fix.changes?.files ?? fix.changedFiles ?? []).length} dosya`,
      source: 'fix',
      fixId: fix.id
    });
  }
  return timeline.filter((item) => item.at).sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

function summarizePayload(payload) {
  if (!payload || typeof payload !== 'object') return '';
  const values = Object.entries(payload).slice(0, 6).map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value).slice(0, 180) : String(value)}`);
  return values.join(' · ');
}

function humanize(value) {
  return String(value ?? 'event').replace(/[._-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
