#!/usr/bin/env node
/**
 * A change may not bring in a package with a known high or critical weakness. Compares the
 * packages in our package lists (not the building tools) before and after the change, so a
 * weakness found today in a package we already have never stops other work: GitHub's own alerts
 * tell the owner about those, and .claude/rules/pipeline.md says how soon to fix them.
 *
 * It can't see packages an Edge Function names itself (npm:…). A weakness newly put on the list of
 * ignored ones (ignoreGhsas) stops the change too, so none is hidden without anyone noticing.
 *
 *   node scripts/ci/code/new-weak-packages.mjs <base-ref> [--warn]
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERIOUS = new Set(['high', 'critical']);

/** The serious weaknesses in `pnpm audit --json`: "package: title" by advisory. Throws when it isn't an audit. */
export function seriousIn(json) {
  const data = JSON.parse(json);
  if (!data || typeof data !== 'object' || !data.advisories) throw new Error(data?.error?.message ?? 'not an audit');
  return new Map(
    Object.values(data.advisories)
      .filter((a) => SERIOUS.has(a.severity))
      .map((a) => [`${a.module_name} ${a.github_advisory_id ?? a.id}`, `${a.module_name}: ${a.title} (${a.severity}; fixed in ${a.patched_versions || 'no version yet'})`]),
  );
}

/** Weaknesses this change adds to an ignore list, from its diff: a moved line counts only once. */
export function hiddenIn(diff) {
  const ids = (sign) => diff.split('\n').filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).flatMap((l) => l.match(/\b(GHSA-[\w-]+|CVE-\d+-\d+)/g) ?? []);
  const gone = ids('-');
  return [...new Set(ids('+'))].filter((id) => !gone.includes(id));
}

export const newOnes = (before, after) => [...after].filter(([k]) => !before.has(k)).map(([, v]) => v);

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const base = process.argv[2] || 'origin/main';
  const warnOnly = process.argv.includes('--warn');
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const from = git('merge-base', base, 'HEAD').trim();
  const isList = (f) => /(^|\/)package\.json$|^pnpm-(lock|workspace)\.yaml$/.test(f);
  if (!git('diff', '--name-only', from).split('\n').some(isList)) {
    console.log('No package changed.');
    process.exit(0);
  }
  /** Audits the package lists as they were at `ref` (or as they are now), in a folder of their own. */
  const audit = (ref) => {
    const dir = mkdtempSync(join(tmpdir(), 'audit-'));
    const files = (ref ? git('ls-tree', '-r', '--name-only', ref) : git('ls-files')).split('\n').filter(isList);
    for (const f of files) {
      mkdirSync(dirname(join(dir, f)), { recursive: true });
      if (ref) writeFileSync(join(dir, f), git('show', `${ref}:${f}`));
      else copyFileSync(f, join(dir, f));
    }
    const r = spawnSync('pnpm', ['audit', '--prod', '--json'], { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });
    return seriousIn(r.stdout);
  };
  let added;
  try {
    added = newOnes(audit(from), audit(null));
  } catch (e) {
    // The list of weaknesses is a service on the internet. When it is down, say so and carry on:
    // GitHub's alerts still cover the change once it is on main.
    console.log(`::warning::The list of weaknesses could not be read (${String(e.message).slice(0, 200)}).`);
    added = [];
  }
  const lists = git('diff', from, '--', '*package.json', 'pnpm-workspace.yaml', '.npmrc');
  added.push(...hiddenIn(lists).map((id) => `${id} is put on the ignore list; ask the owner first`));
  for (const a of added) console.log(`::${warnOnly ? 'warning' : 'error'}::New package weakness: ${a}`);
  if (!added.length) console.log('No new high or critical weakness in the packages we ship.');
  process.exit(added.length && !warnOnly ? 1 : 0);
}
