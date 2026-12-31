import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verdict } from './release-ci-gate.mjs';

const run = (status, conclusion, extra = {}) => ({
  event: 'push', head_branch: 'main', status, conclusion, html_url: `u/${status}/${conclusion}`, ...extra,
});

test('a commit whose push CI on main passed may be released', () => {
  assert.equal(verdict([run('completed', 'success')]).ok, true);
  // A failed first try then a green re-run of the same commit (newest first).
  assert.equal(verdict([run('completed', 'success'), run('completed', 'failure')]).ok, true);
});

test('a CI run still in progress is never treated as passed', () => {
  for (const status of ['queued', 'in_progress', 'waiting', 'pending', 'requested']) {
    const v = verdict([run(status, null)]);
    assert.equal(v.ok, false);
    assert.match(v.message, /still running/);
  }
});

test('red, cancelled or missing CI refuses the release (release #745, 31 Dec 2026)', () => {
  assert.match(verdict([run('completed', 'failure')]).message, /did not pass.*failure/);
  assert.equal(verdict([run('completed', 'cancelled')]).ok, false);
  assert.match(verdict([]).message, /No CI run/);
  assert.match(verdict(undefined).message, /No CI run/);
});

test('only push runs on main count, never a PR or manual run of the same commit', () => {
  assert.equal(verdict([run('completed', 'success', { event: 'pull_request' })]).ok, false);
  assert.equal(verdict([run('completed', 'success', { event: 'workflow_dispatch' })]).ok, false);
  assert.equal(verdict([run('completed', 'success', { head_branch: 'feature' })]).ok, false);
});
