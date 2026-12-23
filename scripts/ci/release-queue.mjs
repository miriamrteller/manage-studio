#!/usr/bin/env node
/**
 * Release queue rules for deploy-prod.yml. Every merge starts its own release at
 * once (plan, issue, full every-page test, the owner's hour); only the deploy job
 * waits its turn. These rules keep that safe:
 *
 *   live                     the commit that is live on prod: the newest (by git
 *                            history) of deploy-prod's successful production
 *                            deployments (website-only deploys never count)
 *   decide <release> [live]  "deploy", or "included" when <release> is already in
 *                            what is live (prod never goes backwards)
 *   wait-turn <run-id>       exit 0 when this run may queue its deploy; prints why
 *                            it waits otherwise (a prod-task, functions clean-up or secret
 *                            rotation is waiting or running,
 *                            another release is deploying, or an older release is
 *                            queued to deploy)
 *   stopped <since> <release> releases the owner stopped whose changes this one
 *                            would ship too ("sha run-url" per line)
 *   waiting <run-id>         the other release issues still open ("#n title")
 *
 * Reads GitHub with `gh api` (GH_TOKEN, GITHUB_REPOSITORY). Pure rules are exported
 * and tested in release-queue.test.mjs.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** The other workflows that share the supabase-deploy-prod concurrency group. */
export const SHARED_QUEUE = ['prod-task.yml', 'prod-functions-cleanup.yml', 'rotate-secrets.yml'];

const ACTIVE = new Set(['queued', 'in_progress', 'waiting', 'requested', 'pending']);

/** The newest commit of those given, by git history (later commits contain earlier ones). */
export function newestByHistory(shas, isAncestor) {
  let best = null;
  for (const sha of shas) {
    if (!sha) continue;
    if (best === null || (sha !== best && isAncestor(best, sha))) best = sha;
  }
  return best;
}

/**
 * The commits deploy-prod itself put live. Other workflows (deploy-marketing, deploy-web)
 * also record "production" deployments, but they ship only the website or the web app,
 * never the database and functions, so they must never count as the live release.
 * Each item: { sha, status } where status is the deployment's latest status.
 */
export const RELEASE_WORKFLOW = '.github/workflows/deploy-prod.yml';
export function releaseDeployments(items, workflowOfRun) {
  const shas = [];
  for (const { sha, status } of items) {
    if (status?.state !== 'success') continue;
    const runId = String(status.target_url ?? status.log_url ?? '').match(/\/actions\/runs\/(\d+)/)?.[1];
    if (runId && workflowOfRun(runId) === RELEASE_WORKFLOW) shas.push(sha);
  }
  return shas;
}

/** "included" when the release is the live commit or an ancestor of it: deploying it would go backwards. */
export function decide(release, live, isAncestor) {
  if (!live) return 'deploy';
  if (release === live || isAncestor(release, live)) return 'included';
  return 'deploy';
}

/**
 * Whether this run must wait before its deploy job joins the supabase-deploy-prod queue.
 * GitHub keeps only one pending job in a concurrency group and cancels the older one, so
 * a release queues only when the queue is empty: that way it never pushes out a pending
 * prod-task, and two releases never wait in the queue at once (first come, first served).
 * Releases still inside their hour are not waited for, so an early release is never held up.
 */
export function waitReason({ runId, prodTaskRuns, releaseRuns }) {
  const task = prodTaskRuns.find((r) => ACTIVE.has(r.status));
  if (task) return `prod-task run ${task.id} is ${task.status}`;
  for (const run of releaseRuns) {
    if (run.id === runId) continue;
    const deploy = (run.jobs ?? []).find((j) => j.name === 'deploy');
    if (!deploy || !ACTIVE.has(deploy.status)) continue;
    if (deploy.status === 'in_progress') return `release run ${run.id} is deploying`;
    if (run.id < runId) return `older release run ${run.id} is queued to deploy`;
  }
  return null;
}

/** Runs the owner stopped (cancelled after their release issue was opened). */
export function stoppedRuns(runs) {
  return runs.filter(
    (r) =>
      r.conclusion === 'cancelled' &&
      r.event === 'workflow_run' &&
      (r.jobs ?? []).some((j) => j.name === 'notify' && j.conclusion === 'success'),
  );
}

// ---------------------------------------------------------------- CLI

const repo = () => process.env.GITHUB_REPOSITORY;
const gh = (...args) => execFileSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const json = (...args) => JSON.parse(gh(...args));
const isAncestor = (a, b) => {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', a, b], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
const known = (sha) => {
  try {
    execFileSync('git', ['cat-file', '-e', `${sha}^{commit}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

function liveSha() {
  const deployments = json(`repos/${repo()}/deployments?environment=production&per_page=50`);
  const withStatus = deployments.map((d) => ({
    sha: d.sha,
    status: json(`repos/${repo()}/deployments/${d.id}/statuses?per_page=1`)[0],
  }));
  const paths = new Map();
  const workflowOfRun = (runId) => {
    if (!paths.has(runId)) {
      let path = null;
      try {
        path = json(`repos/${repo()}/actions/runs/${runId}`).path ?? null;
      } catch {
        path = null;
      }
      paths.set(runId, path);
    }
    return paths.get(runId);
  };
  return newestByHistory(releaseDeployments(withStatus, workflowOfRun).filter(known), isAncestor);
}

function runsOf(workflow, status) {
  return json(`repos/${repo()}/actions/workflows/${workflow}/runs?status=${status}&per_page=50`).workflow_runs ?? [];
}
const withJobs = (run) => ({ ...run, jobs: json(`repos/${repo()}/actions/runs/${run.id}/jobs?per_page=50`).jobs ?? [] });

function main([cmd, ...args]) {
  if (cmd === 'live') {
    console.log(liveSha() ?? '');
    return 0;
  }
  if (cmd === 'decide') {
    const [release, given] = args;
    const live = given ?? liveSha();
    console.log(decide(release, live, isAncestor));
    return 0;
  }
  if (cmd === 'wait-turn') {
    const runId = Number(args[0]);
    // Every other workflow in the supabase-deploy-prod queue counts as a prod task.
    const prodTaskRuns = SHARED_QUEUE.flatMap((wf) =>
      ['queued', 'in_progress', 'waiting', 'requested', 'pending'].flatMap((s) => runsOf(wf, s)),
    );
    const releaseRuns = ['queued', 'in_progress', 'waiting'].flatMap((s) => runsOf('deploy-prod.yml', s)).map(withJobs);
    const why = waitReason({ runId, prodTaskRuns, releaseRuns });
    if (why) {
      console.log(why);
      return 1;
    }
    return 0;
  }
  if (cmd === 'stopped') {
    const [since, release] = args;
    const runs = runsOf('deploy-prod.yml', 'cancelled')
      .filter((r) => known(r.head_sha) && isAncestor(r.head_sha, release) && (!since || !isAncestor(r.head_sha, since)))
      .map(withJobs);
    for (const r of stoppedRuns(runs)) console.log(`${r.head_sha} ${r.html_url}`);
    return 0;
  }
  if (cmd === 'waiting') {
    const runId = String(args[0] ?? '');
    const issues = json(`repos/${repo()}/issues?state=open&per_page=50`);
    for (const i of issues) {
      if (/^Release [0-9a-f]{7} goes live at /.test(i.title) && !(i.body ?? '').includes(`/actions/runs/${runId}`)) {
        console.log(`#${i.number} ${i.title}`);
      }
    }
    return 0;
  }
  console.error('usage: release-queue.mjs live | decide <sha> [live] | wait-turn <run-id> | stopped <since> <sha> | waiting <run-id>');
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main(process.argv.slice(2)));
}
