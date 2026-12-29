#!/usr/bin/env node
/**
 * A database change must be safe while people are using the app (.claude/rules/database.md).
 * Looks only at the migration files a change adds:
 *
 *   1. It says how long it may wait for a busy table: SET lock_timeout = '10s'; near the top. A
 *      change that waits holds up everyone behind it; the release tries again by itself.
 *   2. It doesn't break the app that is live until the new one is out: no dropped or renamed table
 *      or column, changed type, or new "must be filled in" rule. Add the new, move the code over,
 *      and take the old away in a later release.
 *   3. It doesn't change what people saved (owner: a release changes code only, never live data).
 *
 * Safe for a reason? Say it in a comment right above the statement:   -- safe: nothing reads it since #123
 *
 *   node scripts/ci/migration-safety.mjs <base-ref> [--warn]
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Splits SQL into statements, each with the comments above and inside it. */
export function statements(sql) {
  const out = [];
  let code = '';
  let comments = '';
  let i = 0;
  let line = 1;
  let start = 0;
  const push = () => {
    if (code.trim()) out.push({ code: code.replace(/\s+/g, ' ').trim(), comments, line: start });
    if (code.trim()) comments = '';
    code = '';
    start = 0;
  };
  const take = (n) => {
    const s = sql.slice(i, i + n);
    if (!start && s.trim()) start = line;
    line += (s.match(/\n/g) ?? []).length;
    i += n;
    return s;
  };
  while (i < sql.length) {
    const rest = sql.slice(i, i + 80);
    let m;
    if (rest.startsWith('--')) {
      const end = sql.indexOf('\n', i);
      comments += sql.slice(i, end < 0 ? sql.length : end) + '\n';
      i = end < 0 ? sql.length : end;
    } else if (rest.startsWith('/*')) {
      const end = sql.indexOf('*/', i + 2);
      const stop = end < 0 ? sql.length : end + 2;
      const text = sql.slice(i, stop);
      comments += text + '\n';
      line += (text.match(/\n/g) ?? []).length;
      i = stop;
    } else if (sql[i] === "'" || sql[i] === '"') {
      const q = sql[i];
      let j = i + 1;
      while (j < sql.length && (sql[j] !== q || sql[j + 1] === q)) j += sql[j] === q ? 2 : 1;
      code += take(j + 1 - i);
    } else if ((m = rest.match(/^\$[A-Za-z_]*\$/)) && !/\w$/.test(code)) {
      const end = sql.indexOf(m[0], i + m[0].length);
      code += take((end < 0 ? sql.length : end + m[0].length) - i);
    } else if (sql[i] === ';') {
      i += 1;
      push();
    } else code += take(1);
  }
  push();
  return out;
}

const NAME = String.raw`(?:if\s+(?:not\s+)?exists\s+)?(?:only\s+)?((?:"?\w+"?\.)?"?\w+"?)`;
const bare = (n) => n.replace(/"/g, '').replace(/^public\./i, '').toLowerCase();

/** What is unsafe in one new migration: [{ line, what }]. */
export function problemsIn(sql) {
  const list = statements(sql);
  const problems = [];
  if (!list.some((s) => /^set\s+(local\s+|session\s+)?lock_timeout\b/i.test(s.code))) {
    problems.push({ line: 1, what: "no waiting limit: start with SET lock_timeout = '10s';" });
  }
  const made = new Set();
  const madeFunctions = new Set();
  for (const s of list) {
    let m = s.code.match(new RegExp(String.raw`^create\s+(?:unlogged\s+)?table\s+${NAME}`, 'i'));
    if (m) made.add(bare(m[1]));
    m = s.code.match(new RegExp(String.raw`^create\s+(?:or\s+replace\s+)?(?:function|procedure|view|materialized\s+view)\s+${NAME}`, 'i'));
    if (m) madeFunctions.add(bare(m[1]));
  }
  const check = (s, code) => {
    const say = (what) => problems.push({ line: s.line, what });
    const table = code.match(new RegExp(String.raw`^alter\s+table\s+${NAME}`, 'i'));
    if (table && !made.has(bare(table[1]))) {
      const t = bare(table[1]);
      if (/\bdrop\s+column\b/i.test(code)) say(`${t}: drops a column the live app may still read`);
      if (/\brename\s+(to|column|\w+\s+to)\b/i.test(code)) say(`${t}: renames something the live app still calls by its old name`);
      if (/\balter\s+(column\s+)?"?\w+"?\s+(set\s+data\s+)?type\b/i.test(code)) say(`${t}: changes a column's type, which rewrites the table while everyone waits`);
      if (/\bset\s+not\s+null\b/i.test(code)) say(`${t}: a column must now be filled in, but the live app may still leave it empty`);
      for (const add of code.split(/,(?=\s*add\s)/i)) {
        if (/\badd\s+(column\s+)/i.test(add) && /\bnot\s+null\b/i.test(add.replace(/check\s*\(.*$/i, '')) && !/\b(default|generated)\b/i.test(add)) say(`${t}: a new column that must be filled in, with no default`);
      }
    }
    let m = code.match(new RegExp(String.raw`^drop\s+table\s+${NAME}`, 'i'));
    if (m && !made.has(bare(m[1]))) say(`drops the table ${bare(m[1])}`);
    m = code.match(new RegExp(String.raw`^drop\s+(?:function|procedure|view|materialized\s+view)\s+${NAME}`, 'i'));
    if (m && !madeFunctions.has(bare(m[1]))) say(`drops ${bare(m[1])}, which the live app may still call, and doesn't make it again here`);
    m = code.match(/^truncate\b/i) ?? code.match(new RegExp(String.raw`^(?:update|delete\s+from)\s+${NAME}`, 'i'));
    if (m && !(m[1] && made.has(bare(m[1])))) say('changes or deletes saved data: a release changes code only');
  };
  for (const s of list) {
    if (/^\s*(--|\/\*)?.*\bsafe:\s*\S/im.test(s.comments)) continue;
    // A DO block runs at once, so what is in it counts too; a function's body only runs later.
    const block = s.code.match(/^do\s+(?:language\s+\w+\s+)?(\$\w*\$)([\s\S]*)\1/i);
    if (block) {
      for (const part of block[2].split(/;|\bthen\b|\bbegin\b|\bloop\b|\belse\b/i)) check(s, part.trim());
    } else check(s, s.code);
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const base = process.argv[2] || 'origin/main';
  const warnOnly = process.argv.includes('--warn');
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).split('\n').filter(Boolean);
  const from = git('merge-base', base, 'HEAD')[0];
  const added = [
    ...git('diff', '--name-only', '--diff-filter=A', from, '--', 'supabase/migrations'),
    ...git('ls-files', '--others', '--exclude-standard', '--', 'supabase/migrations'),
  ].filter((f) => f.endsWith('.sql'));
  let bad = 0;
  for (const f of added) {
    for (const p of problemsIn(readFileSync(f, 'utf8'))) {
      bad += 1;
      console.log(`::${warnOnly ? 'warning' : 'error'} file=${f},line=${p.line}::${p.what}`);
    }
  }
  if (bad) console.log('\nHow to do it safely: .claude/rules/database.md. Safe for a reason? Put  -- safe: why  right above the statement.');
  else console.log(`New migrations are safe to run while the app is in use (${added.length} new).`);
  process.exit(bad && !warnOnly ? 1 : 0);
}
