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
    if (code.trim()) {
      out.push({ code: code.trim(), comments, line: start });
      comments = '';
    }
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
      const text = sql.slice(i, end < 0 ? sql.length : end) + '\n';
      // On the same line as the end of a statement, it is about that one and not the next.
      const lineSoFar = sql.slice(sql.lastIndexOf('\n', i - 1) + 1, i);
      if (!code.trim() && lineSoFar.trim() && out.length) out.at(-1).comments += text;
      else comments += text;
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
      const escapes = q === "'" && /(^|[^\w])e$/i.test(code); // E'it\'s'
      while (j < sql.length && (sql[j] !== q || sql[j + 1] === q)) j += sql[j] === q || (escapes && sql[j] === '\\') ? 2 : 1;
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

const SAVED = 'changes or deletes saved data: a release changes code only';
/** Our own settings, not something people saved: a release may change them. */
const OURS = new Set(['storage.buckets', 'feature_definitions']);
/** A comment line that is only for this: `-- safe: why`. */
const SAFE = /^[ \t]*(?:--|\/\*)[ \t]*safe:[ \t]*\S/im;

/** The code on one line, with what is inside quotes left out, so words in a text don't count. */
const noText = (code) => code.replace(/'(?:[^']|'')*'/g, "''").replace(/\s+/g, ' ').trim();

/** The steps of a DO block, each with its own comments. */
function parts(body) {
  return statements(body).flatMap((s) =>
    s.code.split(/\bthen\b|\bbegin\b|\bloop\b|\belse\b/i).map((code) => ({ code: code.trim(), comments: s.comments })),
  );
}

/** Splits on commas that aren't inside brackets. */
function splitOutside(code) {
  const out = [''];
  let depth = 0;
  for (const ch of code) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) out.push('');
    else out[out.length - 1] += ch;
  }
  return out;
}

/** What is unsafe in one new migration: [{ line, what }]. */
export function problemsIn(sql) {
  const list = statements(sql);
  const problems = [];
  // Before anything else that touches the database; 0 would mean "wait for ever".
  const first = list.findIndex((s) => !/^(set|begin|start\s+transaction)\b/i.test(s.code));
  const limits = (first < 0 ? list : list.slice(0, first)).filter((s) => /^set\s+(local\s+|session\s+)?lock_timeout\b/i.test(s.code));
  if (!limits.length || limits.some((s) => /(=|\bto)\s*'?\s*0+\s*[a-z]*\s*'?\s*$/i.test(s.code))) {
    problems.push({ line: 1, what: "no waiting limit: start with SET lock_timeout = '10s';" });
  }
  const made = new Set();
  const madeFunctions = new Set();
  for (const s of list) {
    let m = s.code.match(new RegExp(String.raw`^create\s+(?:(?:global|local)\s+)?(?:unlogged\s+|temp\s+|temporary\s+)?table\s+${NAME}`, 'i'));
    if (m) made.add(bare(m[1]));
    m = s.code.match(new RegExp(String.raw`^create\s+(?:or\s+replace\s+)?(?:function|procedure|view|materialized\s+view)\s+${NAME}`, 'i'));
    if (m) madeFunctions.add(bare(m[1]));
  }
  const check = (s, code) => {
    const say = (what) => problems.push({ line: s.line, what });
    const table = code.match(new RegExp(String.raw`^alter\s+table\s+${NAME}`, 'i'));
    if (table && !made.has(bare(table[1]))) {
      const t = bare(table[1]);
      // One ALTER TABLE can hold several actions, each after a comma.
      for (const action of splitOutside(code.slice(table[0].length))) {
        const a = action.trim();
        const drop = a.match(/^drop\s+(column\b)?\s*(?:if\s+exists\s+)?"?(\w+)"?/i);
        if (drop && (drop[1] || !/^(constraint|expression|identity|default|not)$/i.test(drop[2]))) say(`${t}: drops a column the live app may still read`);
        if (/^rename\b/i.test(a) && !/^rename\s+constraint\b/i.test(a)) say(`${t}: renames something the live app still calls by its old name`);
        if (/^alter\s+(column\s+)?"?\w+"?\s+(set\s+data\s+)?type\b/i.test(a)) say(`${t}: changes a column's type, which rewrites the table while everyone waits`);
        if (/^alter\b.*\bset\s+not\s+null\b/i.test(a)) say(`${t}: a column must now be filled in, but the live app may still leave it empty`);
        const add = a.match(/^add\s+(column\b)?\s*(?:if\s+not\s+exists\s+)?"?(\w+)"?/i);
        if (add && (add[1] || !/^(constraint|check|unique|primary|foreign|exclude)$/i.test(add[2]))) {
          const rules = a.replace(/check\s*\(.*$/i, '');
          if (/\bnot\s+null\b/i.test(rules) && !/\b(default|generated)\b/i.test(rules)) say(`${t}: a new column that must be filled in, with no default`);
        }
      }
    }
    let m = code.match(/^drop\s+table\s+(?:if\s+exists\s+)?(.*?)(?:\s+(?:cascade|restrict))?$/i);
    for (const name of m ? m[1].split(',').map((x) => bare(x.trim())) : []) {
      if (!made.has(name)) say(`drops the table ${name}`);
    }
    m = code.match(new RegExp(String.raw`^drop\s+(?:function|procedure|view|materialized\s+view)\s+${NAME}`, 'i'));
    if (m && !madeFunctions.has(bare(m[1]))) say(`drops ${bare(m[1])}, which the live app may still call, and doesn't make it again here`);
    if (/^truncate\b/i.test(code)) say(SAVED);
    // Also inside WITH … and after ON CONFLICT DO. A policy, trigger, grant or function only names them.
    if (/^(with|insert|update|delete|merge|explain)\b/i.test(code)) {
      const into = code.match(new RegExp(String.raw`^insert\s+into\s+${NAME}`, 'i'));
      if (/\bdo\s+update\b/i.test(code) && !(into && (made.has(bare(into[1])) || OURS.has(bare(into[1]))))) say(SAVED);
      else {
        for (const c of code.matchAll(new RegExp(String.raw`(?:^|[\s(])(?:update|delete\s+from|merge\s+into)\s+${NAME}`, 'gi'))) {
          if (/\b(do|for)\s*$/i.test(code.slice(0, c.index)) || made.has(bare(c[1])) || OURS.has(bare(c[1]))) continue;
          say(SAVED);
          break;
        }
      }
    }
  };
  for (const s of list) {
    if (SAFE.test(s.comments)) continue;
    // A DO block runs at once, so what is in it counts too; a function's body only runs later.
    const block = s.code.match(/^do\s+(?:language\s+\w+\s+)?(\$\w*\$)([\s\S]*)\1/i);
    for (const part of block ? parts(block[2]) : [{ code: s.code, comments: '' }]) {
      if (SAFE.test(part.comments)) continue;
      // Text run as a command counts as that command.
      const run = part.code.match(/^execute\s+(?:format\s*\(\s*)?'((?:[^']|'')*)'/i);
      check(s, noText(run ? run[1].replace(/''/g, "'") : part.code));
    }
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const base = process.argv[2] || 'origin/main';
  const warnOnly = process.argv.includes('--warn');
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).split('\n').filter(Boolean);
  const from = git('merge-base', base, 'HEAD')[0];
  const added = [
    ...git('diff', '--name-only', '--no-renames', '--diff-filter=A', from, '--', 'supabase/migrations'),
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
