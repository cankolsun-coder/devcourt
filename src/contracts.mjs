/** @typedef {'low'|'medium'|'high'|'critical'} RiskLevel */
/** @typedef {'info'|'low'|'medium'|'high'|'critical'} Severity */
/** @typedef {'planned'|'scope_approved'|'implementing'|'testing'|'reviewing'|'judging'|'human_approval'|'pr_ready'|'merged'|'verified'|'rejected'} WorkflowStage */
/** @typedef {'passed'|'failed'|'missing'|'not_applicable'} EvidenceStatus */
/** @typedef {'approved'|'approved_with_notes'|'changes_required'|'escalate_to_human'|'rejected'} VerdictStatus */

export const RISK_WEIGHT = Object.freeze({ low: 1, medium: 2, high: 3, critical: 4 });
export const SEVERITY_WEIGHT = Object.freeze({ info: 0, low: 1, medium: 2, high: 3, critical: 4 });

export const WORKFLOW_STAGES = Object.freeze([
  'planned',
  'scope_approved',
  'implementing',
  'testing',
  'reviewing',
  'judging',
  'human_approval',
  'pr_ready',
  'merged',
  'verified',
  'rejected'
]);

export function assertEnum(value, allowed, label) {
  if (!allowed.includes(value)) {
    throw new TypeError(`${label} must be one of: ${allowed.join(', ')}`);
  }
  return value;
}

export function assertNonEmptyString(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new TypeError(`${label} must be a non-empty string`);
  }
  return value.trim();
}

export function uniqueStrings(values) {
  return [...new Set((values ?? []).filter((value) => typeof value === 'string' && value.trim()).map((value) => value.trim()))];
}
