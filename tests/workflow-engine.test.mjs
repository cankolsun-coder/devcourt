import test from 'node:test';
import assert from 'node:assert/strict';
import { CaseWorkflow } from '../src/workflow-engine.mjs';

test('allows the normal workflow path', () => {
  const workflow = new CaseWorkflow();
  workflow.transition('scope_approved', 'planner');
  workflow.transition('implementing', 'builder');
  workflow.transition('testing', 'qa');
  assert.equal(workflow.stage, 'testing');
  assert.equal(workflow.history.length, 3);
});

test('rejects invalid transitions', () => {
  const workflow = new CaseWorkflow();
  assert.throws(() => workflow.transition('merged', 'system'), /Invalid workflow transition/);
});
