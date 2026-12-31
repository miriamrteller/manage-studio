#!/usr/bin/env node
/**
 * A manual or prod-* tag release must ship only a commit whose push CI on main passed,
 * as the automatic release already requires (deploy-prod.yml, plan job `if:`).
 * Release #745 went out by hand while main was red (31 Dec 2026).
 *
 * A run still in progress is never treated as passed: the release is refused with a link,
 * to be started again once CI is green. Any doubt (no run, an API error) refuses too.
 *
 *   node scripts/ci/release-ci-gate.mjs <sha>
 * Env: GITHUB_TOKEN (actions: read), GITHUB_REPOSITORY, GITHUB_API_URL.
 */
import { pathToFileURL } from 'node:url';

/** Pure decision on the push CI runs of one commit on main (newest first, as GitHub lists them). */
export function verdict(runs) {
  const push = (runs ?? []).filter((r) => r.event === 'push' && r.head_branch === 'main');
  const passed = push.find((r) => r.status === 'completed' && r.conclusion === 'success');
  if (passed) return { ok: true, message: `CI on main passed for this commit: ${passed.html_url}` };
  const running = push.find((r) => r.status !== 'completed');
  if (running) {
    return {
      ok: false,
      message: `CI on main is still running for this commit, so it isn't known to pass yet: ${running.html_url} Start this release again once it is green.`,
    };
  }
  if (push.length) {
    const r = push[0];
    return {
      ok: false,
      message: `CI on main did not pass for this commit (${r.conclusion}): ${r.html_url} Fix main first, or release a commit whose CI passed.`,
    };
  }
  return { ok: false, message: 'No CI run on main for this commit, so nothing shows it passed. Release a commit on main whose CI passed.' };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const sha = process.argv[2] ?? '';
  const repo = process.env.GITHUB_REPOSITORY ?? '';
  const base = process.env.GITHUB_API_URL ?? 'https://api.github.com';
  let result;
  try {
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`not a full commit sha: "${sha}"`);
    const res = await fetch(
      `${base}/repos/${repo}/actions/workflows/ci.yml/runs?head_sha=${sha}&event=push&branch=main&per_page=20`,
      {
        headers: {
          Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        signal: AbortSignal.timeout(20_000),
      },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    result = verdict((await res.json()).workflow_runs);
  } catch (err) {
    result = { ok: false, message: `Could not read CI for this commit (${err.message}), so the release is refused. Run it again in a minute.` };
  }
  console.log(result.ok ? result.message : `::error::${result.message}`);
  process.exit(result.ok ? 0 : 1);
}
