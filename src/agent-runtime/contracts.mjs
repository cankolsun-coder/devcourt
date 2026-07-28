export const AGENT_RUNTIME_VERSION = '0.9.1';

export const RUNTIME_PHASES = Object.freeze([
  'intake',
  'planning',
  'evidence',
  'routing',
  'execution',
  'verification',
  'review',
  'court',
  'human_approval',
  'delivery',
  'rewind',
  'completed',
  'failed',
  'cancelled'
]);

export const RUNTIME_STATUSES = Object.freeze([
  'planned',
  'running',
  'waiting_human',
  'pr_ready',
  'delivered',
  'rewound',
  'replayed',
  'failed',
  'cancelled'
]);

export const AGENT_ROLES = Object.freeze([
  'planner',
  'repository',
  'browser',
  'analytics',
  'commerce_research',
  'payment_analytics',
  'crm',
  'marketing',
  'verifier',
  'reviewer',
  'court',
  'delivery',
  'rollback'
]);

export const TOOL_RISK = Object.freeze(['read', 'write', 'external', 'irreversible']);
export const APPROVAL_DECISIONS = Object.freeze(['approve', 'reject', 'edit']);

export function assertRuntimePhase(value) {
  if (!RUNTIME_PHASES.includes(value)) throw new TypeError(`Unsupported runtime phase: ${value}`);
  return value;
}

export function assertRuntimeStatus(value) {
  if (!RUNTIME_STATUSES.includes(value)) throw new TypeError(`Unsupported runtime status: ${value}`);
  return value;
}

export function runtimeStatusForPhase(phase) {
  if (phase === 'human_approval') return 'waiting_human';
  if (phase === 'delivery') return 'pr_ready';
  if (phase === 'rewind') return 'rewound';
  if (phase === 'completed') return 'delivered';
  if (phase === 'failed') return 'failed';
  if (phase === 'cancelled') return 'cancelled';
  if (phase === 'intake' || phase === 'planning') return 'planned';
  return 'running';
}
