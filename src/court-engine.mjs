import { SEVERITY_WEIGHT, assertEnum, uniqueStrings } from './contracts.mjs';
import { normalizePolicy, evaluateChangeRequest } from './policy-engine.mjs';

const EVIDENCE_STATUSES = ['passed', 'failed', 'missing', 'not_applicable'];
const SEVERITIES = Object.keys(SEVERITY_WEIGHT);

function requiredForRisk(mapping, risk) {
  return uniqueStrings(mapping?.[risk] ?? []);
}

export function judgeCase(rawPolicy, courtCase) {
  const policy = normalizePolicy(rawPolicy);
  const risk = courtCase.changeRequest?.risk;
  const scope = evaluateChangeRequest(policy, courtCase.changeRequest ?? {});
  const evidence = Array.isArray(courtCase.evidence) ? courtCase.evidence : [];
  const findings = Array.isArray(courtCase.findings) ? courtCase.findings : [];
  const prosecutorReviews = Array.isArray(courtCase.prosecutorReviews) ? courtCase.prosecutorReviews : [];
  const reasons = [];
  const notes = [];

  if (!scope.accepted) {
    reasons.push(...scope.blockers.map((blocker) => ({ code: blocker.code, message: blocker.message })));
  }

  const criticalFindings = findings.filter((finding) => {
    assertEnum(finding.severity, SEVERITIES, 'finding.severity');
    return finding.status !== 'resolved' && finding.severity === 'critical';
  });

  if (policy.deterministicGates.rejectOnCriticalFinding && criticalFindings.length > 0) {
    reasons.push({ code: 'CRITICAL_FINDING', message: `${criticalFindings.length} unresolved critical finding(s) block release.` });
  }

  const requiredEvidence = requiredForRisk(policy.requiredEvidenceByRisk, risk);
  const evidenceByType = new Map(evidence.map((item) => [item.type, item]));
  for (const evidenceType of requiredEvidence) {
    const item = evidenceByType.get(evidenceType);
    const status = item?.status ?? 'missing';
    assertEnum(status, EVIDENCE_STATUSES, 'evidence.status');
    if (status === 'failed' || status === 'missing') {
      reasons.push({ code: 'REQUIRED_EVIDENCE_FAILED', message: `${evidenceType} evidence is ${status}.` });
    }
  }

  const rollbackRequired = policy.deterministicGates.requireRollbackForRisk.includes(risk);
  if (rollbackRequired) {
    const rollback = evidenceByType.get('rollback_plan');
    if (!rollback || rollback.status !== 'passed') {
      reasons.push({ code: 'ROLLBACK_REQUIRED', message: `${risk} risk changes require a passing rollback_plan.` });
    }
  }

  const requiredProsecutors = requiredForRisk(policy.requiredProsecutorsByRisk, risk);
  const reviewsByRole = new Map(prosecutorReviews.map((review) => [review.role, review]));
  for (const role of requiredProsecutors) {
    const review = reviewsByRole.get(role);
    if (!review) {
      reasons.push({ code: 'PROSECUTOR_MISSING', message: `${role} review is required.` });
    } else if (review.decision === 'reject') {
      reasons.push({ code: 'PROSECUTOR_REJECTED', message: `${role} rejected the change.` });
    } else if (review.decision === 'changes_required') {
      notes.push({ code: 'PROSECUTOR_CHANGES', message: `${role} requested changes.` });
    }
  }

  if (reasons.some((reason) => ['DENIED_PATH', 'DENIED_COMMAND', 'COMMAND_NOT_ALLOWLISTED', 'CRITICAL_FINDING', 'REQUIRED_EVIDENCE_FAILED'].includes(reason.code))) {
    return buildVerdict('rejected', reasons, notes, scope);
  }

  if (reasons.length > 0 || notes.length > 0) {
    return buildVerdict('changes_required', reasons, notes, scope);
  }

  if (scope.humanApprovalRequired) {
    return buildVerdict('escalate_to_human', [], [{ code: 'HUMAN_APPROVAL', message: 'Policy requires human approval.' }], scope);
  }

  return buildVerdict('approved', [], [], scope);
}

function buildVerdict(status, reasons, notes, scope) {
  return {
    status,
    releaseAllowed: status === 'approved' || status === 'approved_with_notes',
    humanApprovalRequired: status === 'escalate_to_human' || scope.humanApprovalRequired,
    reasons,
    notes,
    scope,
    decidedAt: new Date().toISOString()
  };
}
