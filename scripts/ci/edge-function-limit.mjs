#!/usr/bin/env node
// Edge Function count vs the Supabase plan limit.
//
// Supabase documents at most 100 Edge Functions per project on the Free plan
// ("Maximum number of functions per project — Free: 100, Pro: 1000",
// https://supabase.com/docs/guides/functions/limits), and a deploy was refused
// at 100 too (see EDGE_FUNCTION_LIMIT). Over the limit, a deploy fails with
// 402 "Max number of functions reached for project".
// The limit is written once, here; every check below reads it from here.
//
//   node scripts/ci/edge-function-limit.mjs repo
//     Counts the functions in supabase/functions. Fails when the repo has more
//     than the limit (it could never deploy); warns when it is close.
//     Runs on every PR (ci.yml, checks job) and in `pnpm check:push`.
//
//   SUPABASE_ACCESS_TOKEN=… node scripts/ci/edge-function-limit.mjs remote <ref> <label> [--md file]
//     Read-only. Lists the functions deployed on a hosted project
//     (GET /v1/projects/{ref}/functions,
//     https://supabase.com/docs/reference/api/v1-list-all-functions) and
//     compares them with the repo: leftovers (deployed, not in the repo) still
//     count towards the limit, so the next deploy fails if repo + leftovers is
//     over it. Runs nightly in db-health.yml for dev and prod.
//
// Exit codes: 0 fine (warnings may be printed), 1 over the limit or the next
// deploy would fail, 2 could not check (no token, API error), 3 (remote only)
// leftovers found: the deploy still fits, but they use up places.

import { readdirSync, existsSync, appendFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Most Edge Functions we allow on one project. Supabase documents 100 for the Free plan, but
 * on 23 Dec 2026 deploy-dev (run 51284024346) was refused with 402 at exactly 100 functions,
 * all of them in the repo. So 100 is already too many in practice (observed, not documented):
 * 99 is the most we allow.
 */
export const EDGE_FUNCTION_LIMIT = 99;
/** Warn when this few places (or fewer) are left. */
export const EDGE_FUNCTION_WARN_HEADROOM = 5;

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

/** Function names in supabase/functions: folders with an index.ts, not _shared or tests. */
export function repoFunctions(dir = join(root, 'supabase/functions')) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && d.name !== 'tests')
    .filter((d) => existsSync(join(dir, d.name, 'index.ts')))
    .map((d) => d.name)
    .sort();
}

/** Repo only: is the count over the limit, or close to it? */
export function assessRepo(count, limit = EDGE_FUNCTION_LIMIT, headroom = EDGE_FUNCTION_WARN_HEADROOM) {
  const left = limit - count;
  if (left < 0) {
    return {
      level: 'error',
      message:
        `The repo has ${count} Edge Functions, ${-left} more than the ${limit} we allow per project (Supabase refuses deploys at 100). ` +
        `Deploys will fail with "Max number of functions reached". Fold the new function into an existing one, ` +
        `or remove one that is no longer used.`,
    };
  }
  if (left <= headroom) {
    return {
      level: 'warning',
      message:
        left === 0
          ? `The repo has ${count} Edge Functions: the most we allow (${limit}) is reached. A new function needs one removed or folded into another first.`
          : `The repo has ${count} Edge Functions: ${left} place${left === 1 ? '' : 's'} left before the most we allow (${limit}).`,
    };
  }
  return { level: 'ok', message: `The repo has ${count} Edge Functions (limit ${limit}, ${left} places left).` };
}

/**
 * Hosted project vs repo. After the next deploy the project holds every repo
 * function plus every leftover, so that union must fit in the limit.
 */
export function assessRemote({ repo, remote, limit = EDGE_FUNCTION_LIMIT, headroom = EDGE_FUNCTION_WARN_HEADROOM }) {
  const repoSet = new Set(repo);
  const remoteSet = new Set(remote);
  const leftovers = [...remoteSet].filter((n) => !repoSet.has(n)).sort();
  const notDeployed = [...repoSet].filter((n) => !remoteSet.has(n)).sort();
  const afterDeploy = repoSet.size + leftovers.length;
  let level = 'ok';
  if (afterDeploy > limit) level = 'error';
  else if (leftovers.length > 0 || limit - afterDeploy <= headroom) level = 'warning';
  return { level, leftovers, notDeployed, deployed: remoteSet.size, inRepo: repoSet.size, afterDeploy, limit };
}

export function remoteMarkdown(label, r) {
  const lines = [`### ${label}: Edge Functions`, ''];
  lines.push(`- deployed: ${r.deployed}, in the repo on main: ${r.inRepo}, limit: ${r.limit}`);
  lines.push(`- after the next deploy: ${r.afterDeploy}${r.afterDeploy > r.limit ? ' (over the limit: the deploy will fail)' : ''}`);
  if (r.leftovers.length) {
    lines.push(`- deployed but not in the repo (${r.leftovers.length}), they still count towards the limit:`);
    for (const n of r.leftovers) lines.push(`  - \`${n}\``);
  }
  if (r.notDeployed.length) {
    lines.push(`- in the repo, not deployed yet (${r.notDeployed.length}):`);
    for (const n of r.notDeployed) lines.push(`  - \`${n}\``);
  }
  lines.push('');
  return lines.join('\n');
}

/** The live project: leftovers there are only ever reported, never deleted by a pipeline. */
export const PROD_REF = 'oogxajjanbyqhljxcmql';

/**
 * Leftovers a deploy may delete: deployed but not in the repo on main. Only for a project
 * that main alone deploys to (dev), never prod. Removing a function folder never deleted
 * it on Supabase, so it kept a place towards the limit (#817: verify-grow-credentials,
 * removed in #788, kept dev at 99/99 for days).
 */
export function pruneTargets({ repo, remote, ref, prodRef = PROD_REF }) {
  if (!ref || ref === prodRef) throw new Error('Refusing to delete Edge Functions on the prod project.');
  const repoSet = new Set(repo);
  return [...new Set(remote)].filter((n) => !repoSet.has(n) && /^[a-z0-9][a-z0-9_-]*$/.test(n)).sort();
}

function annotate(level, message) {
  if (level === 'error') console.log(`::error::${message}`);
  else if (level === 'warning') console.log(`::warning::${message}`);
  else console.log(message);
}

async function main(argv) {
  const [mode, ...rest] = argv;
  if (mode === 'repo') {
    const names = repoFunctions();
    const r = assessRepo(names.length);
    annotate(r.level, r.message);
    return r.level === 'error' ? 1 : 0;
  }
  if (mode === 'remote') {
    const mdIdx = rest.indexOf('--md');
    const md = mdIdx >= 0 ? rest[mdIdx + 1] : null;
    const [ref, label = ref] = mdIdx >= 0 ? [...rest.slice(0, mdIdx), ...rest.slice(mdIdx + 2)] : rest;
    const write = (text) => md && appendFileSync(md, text + '\n');
    if (!ref) {
      console.error('usage: edge-function-limit.mjs remote <ref> <label> [--md file]');
      return 2;
    }
    const token = process.env.SUPABASE_ACCESS_TOKEN;
    if (!token) {
      console.log(`::notice::No SUPABASE_ACCESS_TOKEN: Edge Functions on ${label} not checked.`);
      write(`### ${label}: Edge Functions\n\nNot checked (no SUPABASE_ACCESS_TOKEN).\n`);
      return 2;
    }
    let remote;
    try {
      const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/functions`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      remote = (await res.json()).map((f) => f.slug);
    } catch (e) {
      console.log(`::warning::Could not list the Edge Functions on ${label} (${e.message}).`);
      write(`### ${label}: Edge Functions\n\nNot checked (Supabase API: ${e.message}).\n`);
      return 2;
    }
    const r = assessRemote({ repo: repoFunctions(), remote });
    const text = remoteMarkdown(label, r);
    console.log(text);
    write(text);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
    if (r.level === 'error') {
      annotate('error', `${label}: the next deploy would put ${r.afterDeploy} Edge Functions on the project, over the limit of ${r.limit}. Remove the leftovers listed in the summary first.`);
      return 1;
    }
    if (r.leftovers.length) {
      annotate('warning', `${label}: ${r.leftovers.length} deployed Edge Function(s) are not in the repo and still count towards the limit: ${r.leftovers.join(', ')}.`);
      return 3;
    }
    if (r.level === 'warning') annotate('warning', `${label}: ${r.limit - r.afterDeploy} Edge Function place(s) left before the limit of ${r.limit}.`);
    return 0;
  }
  if (mode === 'prune') {
    const [ref, label = ref] = rest;
    const token = process.env.SUPABASE_ACCESS_TOKEN;
    if (!ref || !token) {
      console.error('usage: SUPABASE_ACCESS_TOKEN=… edge-function-limit.mjs prune <dev-ref> <label>');
      return 2;
    }
    const api = `https://api.supabase.com/v1/projects/${ref}/functions`;
    const headers = { Authorization: `Bearer ${token}` };
    const res = await fetch(api, { headers });
    if (!res.ok) {
      console.log(`::warning::Could not list the Edge Functions on ${label} (HTTP ${res.status}); nothing deleted.`);
      return 0;
    }
    const targets = pruneTargets({ repo: repoFunctions(), remote: (await res.json()).map((f) => f.slug), ref });
    const lines = [`### ${label}: leftover Edge Functions deleted (${targets.length})`];
    for (const n of targets) {
      const del = await fetch(`${api}/${n}`, { method: 'DELETE', headers });
      lines.push(`- \`${n}\`${del.ok ? '' : ` (not deleted: HTTP ${del.status})`}`);
      if (!del.ok) annotate('warning', `${label}: could not delete leftover Edge Function ${n} (HTTP ${del.status}).`);
    }
    const text = lines.join('\n') + '\n';
    console.log(text);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
    return 0;
  }
  console.error('usage: edge-function-limit.mjs repo | remote <ref> <label> [--md file] | prune <dev-ref> <label>');
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
