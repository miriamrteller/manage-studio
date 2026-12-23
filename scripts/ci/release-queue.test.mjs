import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, newestByHistory, stoppedRuns, waitReason } from './release-queue.mjs';

// History a -> b -> c -> d (each commit contains the ones before it).
const order = ['a', 'b', 'c', 'd'];
const isAncestor = (x, y) => order.indexOf(x) < order.indexOf(y);

test('live is the newest successful deployment by history, not by date', () => {
  // b deployed after d (an older release that went out late) must not hide d.
  assert.equal(newestByHistory(['b', 'd', 'a'], isAncestor), 'd');
  assert.equal(newestByHistory([], isAncestor), null);
});

test('never go backwards: a release already contained in what is live is skipped', () => {
  assert.equal(decide('b', 'd', isAncestor), 'included');
  assert.equal(decide('d', 'd', isAncestor), 'included'); // a re-run of the live release
  assert.equal(decide('d', 'b', isAncestor), 'deploy');
  assert.equal(decide('a', null, isAncestor), 'deploy'); // first release from the pipeline
});

const job = (name, status, conclusion = null) => ({ name, status, conclusion });

test('a waiting or running prod-task holds every release', () => {
  for (const status of ['queued', 'in_progress', 'waiting', 'pending']) {
    assert.match(waitReason({ runId: 9, prodTaskRuns: [{ id: 5, status }], releaseRuns: [] }), /prod-task run 5/);
  }
  assert.equal(waitReason({ runId: 9, prodTaskRuns: [{ id: 5, status: 'completed' }], releaseRuns: [] }), null);
});

test('another release deploying holds this one, older or newer', () => {
  const r = (id) => ({ id, jobs: [job('deploy', 'in_progress')] });
  assert.match(waitReason({ runId: 9, prodTaskRuns: [], releaseRuns: [r(7)] }), /run 7 is deploying/);
  assert.match(waitReason({ runId: 9, prodTaskRuns: [], releaseRuns: [r(12)] }), /run 12 is deploying/);
});

test('first come, first served: an older release queued to deploy goes first', () => {
  const queued = (id) => ({ id, jobs: [job('deploy', 'queued')] });
  assert.match(waitReason({ runId: 9, prodTaskRuns: [], releaseRuns: [queued(7)] }), /older release run 7/);
  assert.equal(waitReason({ runId: 9, prodTaskRuns: [], releaseRuns: [queued(12)] }), null);
});

test('a release still in its hour never holds an early release', () => {
  const inHour = { id: 7, jobs: [job('release-window', 'waiting'), job('full-flows', 'in_progress')] };
  assert.equal(waitReason({ runId: 9, prodTaskRuns: [], releaseRuns: [inHour] }), null);
});

test('its own run never holds it', () => {
  assert.equal(waitReason({ runId: 9, prodTaskRuns: [], releaseRuns: [{ id: 9, jobs: [job('deploy', 'queued')] }] }), null);
});

test('stopped releases: cancelled by the owner after the release issue was opened', () => {
  const runs = [
    { id: 1, conclusion: 'cancelled', event: 'workflow_run', jobs: [job('notify', 'completed', 'success')] },
    // replaced in the queue before it started: never announced, not a stop
    { id: 2, conclusion: 'cancelled', event: 'workflow_run', jobs: [] },
    { id: 3, conclusion: 'cancelled', event: 'workflow_dispatch', jobs: [] },
    { id: 4, conclusion: 'success', event: 'workflow_run', jobs: [job('notify', 'completed', 'success')] },
  ];
  assert.deepEqual(stoppedRuns(runs).map((r) => r.id), [1]);
});

// The workflow must keep the queue's guarantees (plain text checks, no YAML parser).
test('deploy-prod: only the deploy job queues, and it checks order and its turn', async () => {
  const { readFileSync } = await import('node:fs');
  const wf = readFileSync(new URL('../../.github/workflows/deploy-prod.yml', import.meta.url), 'utf8');
  const top = wf.slice(0, wf.indexOf('\njobs:'));
  assert.ok(!/^concurrency:/m.test(top), 'no workflow-level concurrency: each release must start its test and hour at once');
  const job = (name) => {
    const start = wf.indexOf(`\n  ${name}:\n`);
    assert.ok(start >= 0, `job ${name} exists`);
    const rest = wf.slice(start + 1);
    const next = rest.slice(3).search(/\n {2}[a-z-]+:\n/);
    return next < 0 ? rest : rest.slice(0, next + 3);
  };
  const deploy = job('deploy');
  assert.match(deploy, /concurrency:\s*\n\s*group: supabase-deploy-prod\s*\n\s*cancel-in-progress: false/);
  assert.match(deploy, /needs: \[[^\]]*wait-turn[^\]]*\]/);
  assert.match(deploy, /needs\.wait-turn\.result == 'success'/);
  assert.match(deploy, /release-queue\.mjs decide/, 'deploy skips a release already live');
  assert.match(job('wait-turn'), /release-queue\.mjs wait-turn/);
  assert.match(job('notify'), /release-queue\.mjs stopped/, 'the issue flags stopped releases it ships');
  assert.match(job('close-release-issue'), /Included in release/);
});

test('wait-turn yields to every other workflow in the supabase-deploy-prod queue', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const { SHARED_QUEUE } = await import('./release-queue.mjs');
  const dir = new URL('../../.github/workflows/', import.meta.url);
  const sharing = readdirSync(dir)
    .filter((f) => f !== 'deploy-prod.yml' && /group:[^\n]*'?supabase-deploy-prod/.test(readFileSync(new URL(f, dir), 'utf8')))
    .sort();
  assert.deepEqual([...SHARED_QUEUE].sort(), sharing);
});

test('a manual full regression on main is never replaced by push CI', async () => {
  const { readFileSync } = await import('node:fs');
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const group = ci.match(/^concurrency:\s*\n\s*group: (.+)$/m)?.[1] ?? '';
  assert.match(group, /github\.event_name == 'workflow_dispatch' && format\('regression-\{0\}', github\.run_id\)/);
});

// Bug 23 Dec 2026: deploy-marketing's "production" deployment of e6de533 (website only)
// was taken as live, so c05e7bb (carrying the critical fix #762) would have been skipped.
test('bug: a website-only production deployment never counts as live', async () => {
  const { releaseDeployments } = await import('./release-queue.mjs');
  const url = (id) => `https://github.com/o/r/actions/runs/${id}/job/1`;
  const workflows = { 1: '.github/workflows/deploy-prod.yml', 2: '.github/workflows/deploy-marketing.yml', 3: '.github/workflows/deploy-web.yml' };
  const items = [
    { sha: 'd', status: { state: 'success', target_url: url(2) } },
    { sha: 'c', status: { state: 'success', target_url: url(3) } },
    { sha: 'b', status: { state: 'success', target_url: url(1) } },
    { sha: 'a', status: { state: 'failure', target_url: url(1) } },
    { sha: 'e', status: { state: 'success' } },
  ];
  const shas = releaseDeployments(items, (id) => workflows[id]);
  assert.deepEqual(shas, ['b']);
  assert.equal(newestByHistory(shas, isAncestor), 'b');
  assert.equal(decide('c', newestByHistory(shas, isAncestor), isAncestor), 'deploy');
});
