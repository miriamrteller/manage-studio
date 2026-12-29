#!/usr/bin/env node
// Quick checks before pushing a branch: `pnpm check:push`
//
// Runs, for the files this branch changes compared with origin/main, the CI
// checks that most often failed on pull requests in December 2026 (unit tests,
// verify:env, actionlint, migration order and safety, the generated app map and
// email-dist, the Edge Function limit) and the checks behind CLAUDE.md's "Always". It takes a minute or two, so a PR goes green on its first
// CI run instead of failing and being pushed again.
//
//   pnpm check:push            checks for what changed
//   pnpm check:push --all      every check, whatever changed
//
// Needs `pnpm install` first. It never pushes and never changes the branch,
// except that it rebuilds generated files (the app map, email-dist) so you can
// commit them.
// It does not replace CI: browser tests, the local Supabase stack and the
// generated DB types still run only there (see the local-stack job; on a
// types mismatch, that job attaches a patch to apply).

import { execSync, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const all = process.argv.includes('--all');

const sh = (cmd) => execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const has = (cmd) => spawnSync('sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' }).status === 0;

let base = 'origin/main';
try {
  sh('git fetch -q origin main');
} catch {
  console.log('(could not fetch origin/main; comparing with the local copy)');
}
try {
  base = sh('git merge-base origin/main HEAD');
} catch {
  /* keep origin/main */
}
const changed = new Set(
  [sh(`git diff --name-only ${base}`), sh('git ls-files --others --exclude-standard')]
    .join('\n')
    .split('\n')
    .filter(Boolean),
);
const touches = (...prefixes) => all || [...changed].some((f) => prefixes.some((p) => f.startsWith(p)));

const results = [];
function run(name, cmd, { when = true } = {}) {
  if (!when) return;
  process.stdout.write(`\n▶ ${name}\n  ${cmd}\n`);
  const r = spawnSync('sh', ['-c', cmd], { stdio: 'inherit' });
  results.push({ name, ok: r.status === 0 });
}
function note(name, text) {
  results.push({ name, ok: true, note: text });
}

console.log(`Changed files compared with origin/main: ${changed.size}${all ? ' (--all: running everything)' : ''}`);

// Always: cheap and they guard the pipeline.
run('Migrations: append-only, unique, ordered', `bash scripts/ci/check-migrations.sh ${base}`, {
  when: touches('supabase/migrations/'),
});
run('New migrations are safe while people use the app', `node scripts/ci/migration-safety.mjs ${base}`, {
  when: touches('supabase/migrations/'),
});
run('New workflow steps name an exact commit', `node scripts/ci/pinned-actions.mjs ${base}`, { when: touches('.github/') });
run('Edge Function count (Supabase plan limit)', 'node scripts/ci/edge-function-limit.mjs repo', {
  when: touches('supabase/functions/'),
});
run('verify:env (every setting documented in .env.example)', 'node scripts/verify-env.mjs', {
  when: touches('supabase/functions/', 'apps/web/', 'packages/shared/', '.env.example', 'scripts/verify-env.mjs'),
});
run('Pipeline script unit tests', 'node --test scripts/ci/*.test.mjs scripts/ci/code/*.test.mjs', {
  when: touches('scripts/ci/', '.github/PULL_REQUEST_TEMPLATE.md', 'CLAUDE.md', '.claude/', '.cursor/'),
});
// CLAUDE.md, "Always": only what this branch adds, never the old cases.
const appCode = touches('apps/web/src/', 'packages/shared/src/', 'supabase/functions/', 'workers/');
run('No new ignored errors, calls without a time limit, unlimited lists, any or long files', `node scripts/ci/code/ratchets.mjs ${base}`, { when: appCode });
run('Every new promise is waited for', `node scripts/ci/code/unwatched-promises.mjs ${base}`, { when: appCode });
run('No new package with a known serious weakness', `node scripts/ci/code/new-weak-packages.mjs ${base}`, {
  when: [...changed].some((f) => /(^|\/)package\.json$|^pnpm-lock\.yaml$/.test(f)),
});
run('Prod and dev tasks are data-only', 'node scripts/ci/prod-task.mjs check', {
  when: touches('supabase/prod-tasks/', 'supabase/dev-tasks/'),
});

if (touches('.github/')) {
  if (has('actionlint')) run('actionlint', 'actionlint -color');
  else if (has('docker') && spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0)
    run('actionlint', 'docker run --rm -v "$PWD:/repo" --workdir /repo rhysd/actionlint:1.7.7 -color');
  else note('actionlint', 'not run here (no actionlint or Docker): read the workflow diff for shellcheck warnings, e.g. $ inside single quotes');
}

// Generated app map: the assistant test fails when it is stale.
if (touches('apps/web/src/')) {
  run(
    'App map is up to date (supabase/functions/_shared/app-map.ts)',
    'node scripts/build-app-map.mjs && git diff --exit-code --stat -- supabase/functions/_shared/app-map.ts || { echo "The app map changed: commit supabase/functions/_shared/app-map.ts"; exit 1; }',
  );
}

// Warns only (owner, 29 Dec 2026): an action the screens like this one have, missing here.
if (touches('apps/web/src/')) {
  process.stdout.write('\n▶ Actions missing on a screen (never fails)\n');
  const found = sh(`node scripts/ci/screen-actions.mjs ${base}`);
  console.log(found);
  const count = found.match(/^- /gm)?.length ?? 0;
  if (count) note('Actions missing on a screen', `${count}, listed above. Tell the owner in your report, and draw where each one goes`);
}

if (touches('packages/shared/')) run('packages/shared type check', 'pnpm -C packages/shared lint');

// email-dist is build output of packages/shared, committed for the Edge
// Functions. CI's local-stack job fails when it is stale; same check here.
run(
  'email-dist is up to date (supabase/functions/_shared/email-dist)',
  'pnpm -s email:bundle >/dev/null && bash scripts/ci/generated-fresh.sh "run pnpm email:bundle, then commit supabase/functions/_shared/email-dist" supabase/functions/_shared/email-dist',
  { when: touches('packages/shared/', 'scripts/build-legal-sources.mjs', 'scripts/copy-email-bundle.mjs', 'docs/legal/') },
);
if (touches('apps/web/', 'packages/shared/', 'supabase/functions/')) {
  run('Web lint', 'pnpm --filter web lint');
  run('Web type check (app and tests)', 'pnpm -C apps/web exec tsc --noEmit && pnpm --filter web typecheck:tests');
  // Unit tests: the ones that import the changed files, plus every test that
  // scans the source tree (guards such as code layers, hidden shop records,
  // the app map), which `vitest related` cannot see. --all, a change to shared
  // code or a large change runs them all (about 4 minutes on a CI runner).
  const code = [...changed].filter((f) => /^(apps\/web|packages\/shared|supabase\/functions)\/.*\.(ts|tsx|mjs|js)$/.test(f));
  if (all || code.some((f) => f.startsWith('packages/shared/')) || code.length > 40) {
    run('Web unit tests (all)', 'pnpm --filter web test');
  } else {
    const scanners = sourceScanningTests();
    if (scanners.length) run('Web unit tests that scan the source', `pnpm -C apps/web exec vitest run ${scanners.join(' ')}`);
    const webSide = code.filter((f) => !f.startsWith('supabase/'));
    if (webSide.length) {
      const files = webSide.map((f) => `../../${f}`).join(' ');
      run('Web unit tests related to the change', `pnpm -C apps/web exec vitest related --run --passWithNoTests ${files}`);
    }
  }
}

/** Test files (relative to apps/web) that read the repo's files instead of importing them. */
function sourceScanningTests() {
  const dir = join(root, 'apps/web/src');
  const out = [];
  for (const f of readdirSync(dir, { recursive: true })) {
    if (!/\.test\.tsx?$/.test(f)) continue;
    if (/readdirSync|globSync|readFileSync|import\.meta\.glob/.test(readFileSync(join(dir, f), 'utf8'))) out.push(`src/${f}`);
  }
  return out.sort();
}

if (touches('supabase/migrations/') && !changed.has('packages/shared/src/database.types.ts')) {
  note(
    'Generated DB types',
    'migrations changed but packages/shared/src/database.types.ts did not. CI regenerates them; if its local-stack job fails, download its db-types-patch file and git apply it',
  );
}

console.log('\n──── Summary ────');
for (const r of results) console.log(`${r.ok ? (r.note ? '•' : '✓') : '✗'} ${r.name}${r.note ? `: ${r.note}` : ''}`);
const failed = results.filter((r) => !r.ok);
if (!results.length) console.log('Nothing to check for these changes.');
console.log(failed.length ? `\n${failed.length} check(s) failed. Fix them before pushing.` : '\nAll checks passed. Push when ready.');
process.exit(failed.length ? 1 : 0);
