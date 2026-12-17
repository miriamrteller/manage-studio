import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupCliPins, checkPins, loadWorkflows } from './check-cli-pins.mjs';

const step = (v) => `jobs:\n  a:\n    steps:\n      - uses: supabase/setup-cli@v1\n        if: x\n        with:\n          version: ${v}\n\n      - name: next\n        run: echo\n`;

test('reads the pinned version of each setup-cli step', () => {
  assert.deepEqual(setupCliPins(step('2.109.1')), [{ line: 4, version: '2.109.1' }]);
});
test('a step with no version reads as null, not the next step', () => {
  const text = 'steps:\n  - uses: supabase/setup-cli@v1\n  - uses: x/y@v1\n    with:\n      version: 1.2.3\n';
  assert.deepEqual(setupCliPins(text), [{ line: 2, version: null }]);
});
test('"latest" is refused', () => {
  const errors = checkPins({ 'b.yml': step('latest') });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /latest/);
});
test('a missing version is refused', () => {
  assert.match(checkPins({ 'b.yml': 'steps:\n  - uses: supabase/setup-cli@v1\n' })[0], /no version/);
});
test('two different exact versions are refused', () => {
  const errors = checkPins({ 'a.yml': step('2.109.1'), 'b.yml': step('2.110.0') });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /differ/);
});
test('the same exact version everywhere passes', () => {
  assert.deepEqual(checkPins({ 'a.yml': step('2.109.1'), 'b.yml': step('"2.109.1"') }), []);
});
test("this repository's workflows all pin one exact CLI version", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const files = loadWorkflows(root);
  assert.ok(Object.values(files).some((t) => setupCliPins(t).length > 0), 'expected at least one setup-cli step');
  assert.deepEqual(checkPins(files), []);
});
