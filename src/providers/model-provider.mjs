export class ModelProvider {
  get id() { return 'abstract'; }
  async plan() { throw new Error('ModelProvider.plan() is not implemented'); }
  async review() { throw new Error('ModelProvider.review() is not implemented'); }
  async judge() { throw new Error('ModelProvider.judge() is not implemented'); }
}

export class DeterministicModelProvider extends ModelProvider {
  get id() { return 'deterministic-local'; }
  async plan(input) { return { provider: this.id, tasks: input.backlog ?? [] }; }
  async review(input) { return { provider: this.id, decision: input.findings?.length ? 'changes_required' : 'approve' }; }
  async judge(input) { return { provider: this.id, ...input.verdict }; }
}
