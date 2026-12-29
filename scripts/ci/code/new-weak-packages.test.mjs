import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newOnes, seriousIn } from './new-weak-packages.mjs';

const audit = (...list) => JSON.stringify({ advisories: Object.fromEntries(list.map(([id, module_name, severity]) => [id, { id, module_name, severity, title: 't', github_advisory_id: `GHSA-${id}`, patched_versions: '>=2' }])) });

test('only high and critical count', () => {
  assert.equal(seriousIn(audit([1, 'a', 'high'], [2, 'b', 'critical'], [3, 'c', 'moderate'])).size, 2);
});
test('only what the change brings in is reported', () => {
  const before = seriousIn(audit([1, 'a', 'high']));
  assert.deepEqual(newOnes(before, seriousIn(audit([1, 'a', 'high']))), []);
  assert.match(newOnes(before, seriousIn(audit([1, 'a', 'high'], [2, 'b', 'critical']))).join(), /^b: t \(critical/);
});
test('an answer that is not an audit is an error, never "all clear"', () => {
  assert.throws(() => seriousIn('{"error":{"message":"down"}}'), /down/);
  assert.throws(() => seriousIn(''));
});
