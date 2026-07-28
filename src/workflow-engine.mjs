import { WORKFLOW_STAGES, assertEnum } from './contracts.mjs';

const TRANSITIONS = Object.freeze({
  planned: ['scope_approved', 'rejected'],
  scope_approved: ['implementing', 'rejected'],
  implementing: ['testing', 'rejected'],
  testing: ['reviewing', 'implementing', 'rejected'],
  reviewing: ['judging', 'implementing', 'rejected'],
  judging: ['human_approval', 'pr_ready', 'implementing', 'rejected'],
  human_approval: ['pr_ready', 'implementing', 'rejected'],
  pr_ready: ['merged', 'implementing', 'rejected'],
  merged: ['verified', 'rejected'],
  verified: [],
  rejected: []
});

export class CaseWorkflow {
  constructor(initialStage = 'planned', history = []) {
    this.stage = assertEnum(initialStage, WORKFLOW_STAGES, 'initialStage');
    this.history = Array.isArray(history) ? [...history] : [];
  }

  canTransition(nextStage) {
    assertEnum(nextStage, WORKFLOW_STAGES, 'nextStage');
    return TRANSITIONS[this.stage].includes(nextStage);
  }

  transition(nextStage, actor, note = '') {
    assertEnum(nextStage, WORKFLOW_STAGES, 'nextStage');
    if (!this.canTransition(nextStage)) {
      throw new Error(`Invalid workflow transition: ${this.stage} -> ${nextStage}`);
    }

    const previousStage = this.stage;
    this.stage = nextStage;
    const event = {
      from: previousStage,
      to: nextStage,
      actor: actor || 'system',
      note,
      at: new Date().toISOString()
    };
    this.history.push(event);
    return event;
  }

  snapshot() {
    return { stage: this.stage, history: [...this.history] };
  }
}
