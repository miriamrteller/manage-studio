#!/usr/bin/env node
/**
 * Release queue rules for deploy-prod.yml. Every merge starts its own release at
 * once (plan, issue, full every-page test, the owner's hour); only the deploy job
 * waits its turn. These rules keep that safe:
 *
 *   live                     the commit that is live on prod: the newest (by git
 *                            history) of the deploy-prod runs that deployed every
 *                            part (website-only, skipped, dry or half-done runs never count)
 *   decide <release> [live]  "deploy", or "included" when <release> is already in
 *                            what is live (prod never goes backwards)
 *   confirm <decision> <n>   "deploy" instead of "included" when n of the release's
 *                            migrations are not applied on prod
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
 * The commits that are fully live: deploy-prod runs whose deploy job passed "Every part of
 * the release went out". GitHub's "production" deployments can't be used: deploy-marketing,
 * deploy-web, backups and db-health record them too, and a deploy-prod run that skipped
 * (already included), a dry run, or a release that failed half way records one as well.
 */
export const FULL_RELEASE_STEP = 'Every part of the release went out';
export function fullyDeployed(runs) {
  return runs
    .filter((r) =>
      (r.jobs ?? []).some(
        (j) => j.name === 'deploy' && (j.steps ?? []).some((st) => st.name === FULL_RELEASE_STEP && st.conclusion === 'success'),
      ),
    )
    .map((r) => r.head_sha);
}

/**
 * A second, independent check before a release is skipped as "included": the prod
 * database itself. If any migration in this release is not applied on prod, the release
 * is not live whatever GitHub's records say, so it deploys (prod is behind it, not ahead).
 */
export function confirmIncluded(decision, pendingMigrations) {
  if (decision === 'included' && pendingMigrations > 0) return 'deploy';
  return decision;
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
  const runs = runsOf('deploy-prod.yml', 'success').map(withJobs);
  return newestByHistory(fullyDeployed(runs).filter(known), isAncestor);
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
  if (cmd === 'confirm') {
    const [decision, pending] = args;
    console.log(confirmIncluded(decision, Number(pending ?? 0)));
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
