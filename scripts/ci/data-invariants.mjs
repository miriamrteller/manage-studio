#!/usr/bin/env node
/**
 * Data invariants (supabase/invariants/*.sql): things that must always be true in the data.
 * Each file is one SELECT returning the number of rows that break it.
 *
 *   DB_URL=… node scripts/ci/data-invariants.mjs --env dev|prod [--md out.md]
 *
 * Runs each query in a READ ONLY transaction and prints only counts, never rows.
 * Exit 0 all hold, 1 at least one broken, 2 could not check.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = join(root, 'supabase/invariants');

/** The invariants in run order: name, what must be true (first comment line), SQL. */
export function loadInvariants(dir = DIR) {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => {
      const sql = readFileSync(join(dir, f), 'utf8');
      const about = (sql.match(/^--\s*(.+)$/m)?.[1] ?? '').trim();
      const body = sql.replace(/^\s*--.*$/gm, '').trim().replace(/;\s*$/, '');
      return { name: f.replace(/\.sql$/, ''), about, sql: body };
    });
}

/** One query per invariant, wrapped so only a number can come back. */
export function wrap(sql) {
  return `BEGIN READ ONLY;\nSELECT (${sql})::bigint;\nROLLBACK;`;
}

export function summarise(env, results) {
  const broken = results.filter((r) => r.count > 0);
  const failed = results.filter((r) => r.count === null);
  const lines = [`### ${env}: data invariants`, ''];
  for (const r of results) {
    const state = r.count === null ? `could not check (${r.error})` : r.count === 0 ? 'holds' : `**${r.count} row(s) break it**`;
    lines.push(`- \`${r.name}\`: ${state}. ${r.about}`);
  }
  lines.push('');
  return { md: lines.join('\n'), code: broken.length ? 1 : failed.length ? 2 : 0 };
}

function main(argv) {
  const env = argv[argv.indexOf('--env') + 1] || 'db';
  const mdIdx = argv.indexOf('--md');
  const md = mdIdx >= 0 ? argv[mdIdx + 1] : null;
  if (!process.env.DB_URL) {
    console.log(`::notice::No DB_URL: data invariants on ${env} not checked.`);
    return 2;
  }
  const results = loadInvariants().map((inv) => {
    const r = spawnSync('psql', ['-X', '-q', '-tA', '-v', 'ON_ERROR_STOP=1', '-d', process.env.DB_URL, '-c', wrap(inv.sql)], {
      encoding: 'utf8',
    });
    const n = Number.parseInt((r.stdout ?? '').trim().split('\n').find((l) => /^\d+$/.test(l.trim())) ?? '', 10);
    if (r.status !== 0 || Number.isNaN(n)) {
      return { ...inv, count: null, error: (r.stderr ?? '').split('\n')[0].replace(/postgres(ql)?:\/\/\S+/g, '[db]').slice(0, 160) };
    }
    return { ...inv, count: n };
  });
  const { md: text, code } = summarise(env, results);
  console.log(text);
  if (md) appendFileSync(md, `\n${text}\n`);
  for (const r of results) {
    if (r.count > 0) console.log(`::warning::${env}: invariant ${r.name} is broken by ${r.count} row(s).`);
  }
  return code;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main(process.argv.slice(2)));
}
