import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkInputs, hasNonDispatchTrigger, loadWorkflows } from './check-dispatch-inputs.mjs';

const wf = (on, expr) => `name: x\n\non:\n${on}\n\njobs:\n  a:\n    env:\n      X: \${{ ${expr} }}\n`;
const both = '  workflow_dispatch:\n    inputs:\n      go:\n        type: boolean\n  workflow_run:\n    workflows: [CI]';
const dispatchOnly = '  workflow_dispatch:\n    inputs:\n      go:\n        type: boolean';

test('a workflow_run trigger counts as non-dispatch', () => {
  assert.equal(hasNonDispatchTrigger(wf(both, 'true')), true);
  assert.equal(hasNonDispatchTrigger(wf(dispatchOnly, 'true')), false);
});
test('"inputs.x != false" is refused when other events run the workflow', () => {
  const errors = checkInputs({ 'a.yml': wf(both, 'inputs.go != false') });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /inputs\.go != false/);
});
test('"inputs.x == false" is refused too', () => {
  assert.equal(checkInputs({ 'a.yml': wf(both, 'inputs.go == false') }).length, 1);
});
test('the explicit event check passes', () => {
  assert.deepEqual(checkInputs({ 'a.yml': wf(both, "github.event_name != 'workflow_dispatch' || inputs.go") }), []);
});
test('a dispatch-only workflow may compare with false', () => {
  assert.deepEqual(checkInputs({ 'a.yml': wf(dispatchOnly, 'inputs.go != false') }), []);
});
test("this repository's workflows have no null-vs-false input checks", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  assert.deepEqual(checkInputs(loadWorkflows(root)), []);
});
