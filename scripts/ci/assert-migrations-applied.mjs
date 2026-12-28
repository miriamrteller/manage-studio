#!/usr/bin/env node
// After `supabase db push`, every migration file must be in the project's migration history.
//
//   node scripts/ci/assert-migrations-applied.mjs --db-url "$DB_URL"
//
// Why (28 Dec 2026): a migration that merged after a newer one was refused as out of order
// ("Rerun the command with --include-all"), and the retry's next try printed "Remote database
// is up to date" and exited 0. deploy-dev went green without the migration. A green push is
// not proof: this reads the history back (`supabase migration list`) and fails, naming the
// versions, when any file in supabase/migrations is missing from it. It never prints the URL.

import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCliQuiet, runWithRetry } from './supabase-retry.mjs';

const VERSION = /^\d{14}$/;

/**
 * Versions in the Remote column of `supabase migration list` output. The CLI (v2.109) wraps
 * each cell in backticks, e.g. "   `20261228002207` | `20261228002207` | `2026-12-28 00:22:07`",
 * and an empty cell is "` `".
 */
export function remoteVersions(output) {
  const out = new Set();
  for (const line of String(output ?? '').split('\n')) {
    if (!line.includes('|')) continue;
    const remote = (line.split('|')[1] ?? '').replace(/`/g, '').trim();
    if (VERSION.test(remote)) out.add(remote);
  }
  return out;
}

/** Local migration versions (from file names) missing from the remote history. */
export function missingVersions(localFiles, remote) {
  return localFiles
    .map((f) => (f.match(/^(\d{14})_.*\.sql$/) ?? [])[1])
    .filter(Boolean)
    .filter((v) => !remote.has(v))
    .sort();
}

async function main() {
  const i = process.argv.indexOf('--db-url');
  const dbUrl = i > 0 ? process.argv[i + 1] : '';
  if (!dbUrl) {
    console.error('assert-migrations-applied: pass --db-url');
    process.exit(1);
  }
  const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
  const files = readdirSync(join(root, 'supabase/migrations')).filter((f) => f.endsWith('.sql'));
  const res = await runWithRetry(['migration', 'list', '--db-url', dbUrl], {
    label: 'supabase migration list',
    run: runCliQuiet,
  });
  if (res.code !== 0) {
    console.log('::error::supabase migration list failed, so the push could not be checked.');
    process.exit(1);
  }
  const remote = remoteVersions(res.output);
  if (remote.size === 0) {
    console.log('::error::Could not read the migration history from supabase migration list.');
    process.exit(1);
  }
  const missing = missingVersions(files, remote);
  if (missing.length) {
    console.log(`::error::db push left ${missing.length} migration(s) unapplied: ${missing.join(', ')}. `
      + 'An out-of-order version is refused by db push: move its SQL to a version after the newest one '
      + '(see scripts/ci/migration-never-applied.txt).');
    process.exit(1);
  }
  console.log(`All ${files.length} migrations are applied.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
