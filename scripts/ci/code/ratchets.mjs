#!/usr/bin/env node
/**
 * Five habits that may only get rarer (CLAUDE.md, "Always", rules 2, 4 and 5). The code has old
 * cases of each, so a change is compared with the branch it goes into: over the files it touches,
 * none of the five may go up. Nothing to keep up to date, and moving code between files is fine.
 *
 *   ignored-error  a database call whose `error` nobody looks at
 *   no-time-limit  a fetch() on the server with no `signal`
 *   no-limit       a list read with no .limit(), .range() or .single(): the API stops at 1,000 rows
 *   any            `any`, @ts-ignore or @ts-nocheck
 *   long-file      a file that grew past 500 lines
 *
 * Meant on purpose? Say why, on the line or the one above:   // ok(no-limit): one row per weekday
 *
 *   node scripts/ci/code/ratchets.mjs <base-ref> [--warn]     what this change adds (fails, or only warns)
 *   node scripts/ci/code/ratchets.mjs --all                   how many there are in the whole repo
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const MAX_LINES = 500;
export const RULES = {
  'ignored-error': "Look at `error`: a failed read is not an empty one, and a failed save is not saved.",
  'no-time-limit': 'Give the call a time limit: signal: AbortSignal.timeout(ms), and say what happens when it runs out.',
  'no-limit': 'Page through (fetchAllPages), or set .limit() and say on the screen that there are more.',
  any: 'Give it its real type, or `unknown` and check it.',
  'long-file': `Split it: a file over ${MAX_LINES} lines is hard to change safely.`,
};

const CODE = /^(apps\/web\/src|packages\/shared\/src|supabase\/functions|workers\/[^/]+\/src)\/.*\.(ts|tsx)$/;
const NOT_OURS = /(\.test\.tsx?$|__tests__\/|\/src\/test\/|\.generated\.ts$|database\.types\.ts$|\/email-dist\/|\.d\.ts$|\/app-map\.ts$|\/demo\/)/;
export const isChecked = (f) => CODE.test(f) && !NOT_OURS.test(f);

const WRITES = new Set(['insert', 'update', 'upsert', 'delete']);
const BOUNDED = new Set(['limit', 'range', 'single', 'maybeSingle', 'csv']);

/** The method calls of `a.b(...).c(...)`, inside out: [{ name, args }], or null when it isn't one. */
function chainOf(node) {
  const calls = [];
  let n = node;
  for (;;) {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      calls.unshift({ name: n.expression.name.text, args: n.arguments });
      n = n.expression.expression;
    } else if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n)) n = n.expression;
    else if (ts.isPropertyAccessExpression(n)) n = n.expression;
    else return { calls, root: n };
  }
}

/** A database call: .from('table') with a read or write, or .rpc('name'). */
function databaseCall(node) {
  if (!ts.isCallExpression(node)) return null;
  const { calls } = chainOf(node);
  const names = calls.map((c) => c.name);
  if (names.includes('rpc')) return { calls, names, kind: 'rpc' };
  const from = names.indexOf('from');
  if (from < 0 || names.includes('getPublicUrl')) return null;
  const rest = names.slice(from + 1);
  if (rest.some((n) => WRITES.has(n))) return { calls, names, kind: 'write' };
  if (rest.includes('select')) return { calls, names, kind: 'read' };
  return null;
}

const unwrap = (n) => {
  while (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isSatisfiesExpression?.(n)) n = n.expression;
  return n;
};
const enclosing = (n) => {
  let p = n.parent;
  while (p && !ts.isFunctionLike(p) && !ts.isSourceFile(p)) p = p.parent;
  return p;
};
const hasError = (pattern) =>
  pattern.elements.some((e) => (e.propertyName ?? e.name).getText() === 'error' || e.dotDotDotToken);

/** Does the code around look at `<name>.error` (or hand the whole result on)? */
function resultLookedAt(nameNode, scope) {
  const name = nameNode.text;
  let seen = false;
  const visit = (n) => {
    if (seen) return;
    if (ts.isIdentifier(n) && n.text === name && n !== nameNode) {
      const p = n.parent;
      if (ts.isPropertyAccessExpression(p) && p.expression === n) {
        if (p.name.text === 'error' || p.name.text === 'success') seen = true;
      } else if (ts.isVariableDeclaration(p) && p.initializer === n && ts.isObjectBindingPattern(p.name)) {
        if (hasError(p.name)) seen = true;
      } else if (!ts.isPropertyAssignment(p) || p.name !== n) seen = true; // passed on, returned, looped over
    }
    ts.forEachChild(n, visit);
  };
  visit(scope);
  return seen;
}

/** `await q`, where q was built just before: the call it was built with. Anything else as it is. */
function built(node) {
  if (!ts.isIdentifier(node)) return node;
  let found = node;
  const visit = (n) => {
    if (ts.isVariableDeclaration(n) && n.initializer && ts.isIdentifier(n.name) && n.name.text === node.text && n.getStart() < node.getStart()) found = unwrap(n.initializer);
    ts.forEachChild(n, visit);
  };
  visit(enclosing(node));
  return found;
}

/** Is the answer of this awaited (or Promise.all) expression thrown away or read without `error`? */
function ignoresError(awaited) {
  let n = awaited;
  while (ts.isParenthesizedExpression(n.parent) || ts.isAsExpression(n.parent) || ts.isNonNullExpression(n.parent)) n = n.parent;
  const p = n.parent;
  if (ts.isExpressionStatement(p) || ts.isVoidExpression(p)) return true;
  if (ts.isPropertyAccessExpression(p)) return p.name.text !== 'error';
  if (ts.isVariableDeclaration(p)) return bindingIgnores(p.name, enclosing(p));
  return false; // returned, passed to a function, compared: someone else's to look at
}
function bindingIgnores(name, scope) {
  if (ts.isObjectBindingPattern(name)) return !hasError(name);
  if (ts.isIdentifier(name)) return !resultLookedAt(name, scope);
  return false;
}

/** Every case of the five in one file: [{ rule, line, text }]. */
export function findIn(file, source) {
  const found = [];
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines = source.split('\n');
  const server = !file.startsWith('apps/web/') && !file.startsWith('packages/');
  const add = (rule, node, end = node) => {
    const from = sf.getLineAndCharacterOfPosition(node.getStart()).line;
    const to = sf.getLineAndCharacterOfPosition(end.getEnd()).line;
    const why = new RegExp(`ok\\(${rule}\\):\\s*\\S`);
    if (lines.slice(Math.max(0, from - 1), to + 1).some((l) => why.test(l))) return;
    found.push({ rule, line: from + 1, text: node.getText().replace(/\s+/g, ' ').slice(0, 140) });
  };

  const visit = (n) => {
    if (n.kind === ts.SyntaxKind.AnyKeyword) add('any', n.parent);

    if (server && ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'fetch') {
      const init = n.arguments[1] && unwrap(n.arguments[1]);
      const own = init && ts.isObjectLiteralExpression(init);
      const signal = own
        ? init.properties.some((x) => x.name?.getText() === 'signal' || (ts.isSpreadAssignment(x) && /signal/.test(enclosing(n).getText())))
        : init && /\bsignal\b/.test(enclosing(n).getText());
      if (!signal) add('no-time-limit', n, n.expression);
    }

    // A call that isn't even waited for never runs, or fails without a word.
    if (ts.isExpressionStatement(n)) {
      const bareCall = unwrap(ts.isVoidExpression(n.expression) ? n.expression.expression : n.expression);
      if (databaseCall(bareCall) && !chainOf(bareCall).calls.some((c) => c.name === 'then' || c.name === 'catch')) add('ignored-error', n);
    }

    // await <call>, and each call of await Promise.all([...])
    if (ts.isAwaitExpression(n)) {
      const inner = built(unwrap(n.expression));
      if (databaseCall(inner)) {
        if (!chainOf(inner).calls.some((c) => c.name === 'throwOnError' || c.name === 'then' || c.name === 'catch') && ignoresError(n)) add('ignored-error', n);
      } else if (ts.isCallExpression(inner) && inner.expression.getText() === 'Promise.all' && inner.arguments[0] && ts.isArrayLiteralExpression(inner.arguments[0])) {
        const parts = inner.arguments[0].elements;
        const to = n.parent;
        parts.forEach((part, i) => {
          if (!databaseCall(unwrap(part))) return;
          if (ts.isExpressionStatement(to)) add('ignored-error', part);
          else if (ts.isVariableDeclaration(to) && ts.isArrayBindingPattern(to.name)) {
            const el = to.name.elements[i];
            if (!el || ts.isOmittedExpression(el) || bindingIgnores(el.name, enclosing(to))) add('ignored-error', part);
          }
        });
      }
    }

    // A list read, at the outermost call of its chain
    if (ts.isCallExpression(n) && !(ts.isPropertyAccessExpression(n.parent) && ts.isCallExpression(n.parent.parent))) {
      const db = databaseCall(n);
      if (db?.kind === 'read' && !isBounded(n, db)) add('no-limit', n);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);

  lines.forEach((l, i) => {
    if (/@ts-(ignore|nocheck)\b/.test(l) && !/ok\(any\):\s*\S/.test(l)) found.push({ rule: 'any', line: i + 1, text: l.trim().slice(0, 140) });
  });
  const length = lines.length - (lines.at(-1) === '' ? 1 : 0);
  if (length > MAX_LINES && !/ok\(long-file\):\s*\S/.test(lines.slice(0, 5).join('\n'))) found.push({ rule: 'long-file', line: 1, text: `${length} lines` });
  return found;
}

function isBounded(node, { calls, names }) {
  if (names.some((x) => BOUNDED.has(x))) return true;
  const select = calls.find((c) => c.name === 'select');
  if (select?.args[1] && /head:\s*true/.test(select.args[1].getText())) return true; // only counts
  if (calls.some((c) => c.name === 'eq' && c.args[0]?.getText().replace(/['"`]/g, '') === 'id')) return true; // one row
  // let query = supabase.from(...).select(...); ... query = query.limit(20)
  const d = node.parent;
  if (ts.isVariableDeclaration(d) && ts.isIdentifier(d.name)) {
    const later = new RegExp(`\\b${d.name.text}\\b[\\s\\S]{0,400}?\\.(limit|range|single|maybeSingle)\\(`);
    if (later.test(enclosing(d).getText())) return true;
  }
  return false;
}

export function countRules(found) {
  const n = Object.fromEntries(Object.keys(RULES).map((r) => [r, 0]));
  for (const f of found) n[f.rule] += 1;
  return n;
}

/** What a change adds: rules whose number went up, with the cases that weren't there before. */
export function compare(before, after) {
  const was = countRules(before);
  const now = countRules(after);
  return Object.keys(RULES)
    .filter((r) => now[r] > was[r])
    .map((rule) => {
      const old = before.filter((f) => f.rule === rule).map((f) => f.text);
      const cases = after.filter((f) => {
        if (f.rule !== rule) return false;
        const i = old.indexOf(f.text);
        if (i >= 0) old.splice(i, 1);
        return i < 0;
      });
      return { rule, more: now[rule] - was[rule], cases };
    });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  if (process.argv.includes('--all')) {
    const all = git('ls-files').split('\n').filter(isChecked).flatMap((f) => findIn(f, readFileSync(f, 'utf8')).map((x) => ({ ...x, file: f })));
    console.log(countRules(all));
    const rule = process.argv[process.argv.indexOf('--all') + 1];
    if (rule) for (const c of all.filter((x) => x.rule === rule)) console.log(`${c.file}:${c.line}  ${c.text}`);
    process.exit(0);
  }
  const base = process.argv[2] || 'origin/main';
  const warnOnly = process.argv.includes('--warn');
  let changed;
  try {
    const from = git('merge-base', base, 'HEAD').trim();
    changed = git('diff', '--name-status', '-M', from).split('\n').filter(Boolean).map((l) => l.split('\t'));
    changed.push(...git('ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean).map((f) => ['A', f]));
    const before = [];
    const after = [];
    for (const [status, a, b] of changed) {
      const now = b ?? a;
      if (status !== 'A' && isChecked(a)) before.push(...findIn(a, git('show', `${from}:${a}`)));
      if (status !== 'D' && isChecked(now)) after.push(...findIn(now, readFileSync(now, 'utf8')).map((x) => ({ ...x, file: now })));
    }
    const worse = compare(before, after);
    for (const { rule, more, cases } of worse) {
      console.log(`\n${rule}: ${more} more than before. ${RULES[rule]}`);
      for (const c of cases) console.log(`::${warnOnly ? 'warning' : 'error'} file=${c.file},line=${c.line}::${rule}: ${c.text}`);
    }
    if (!worse.length) console.log('No new ignored errors, calls without a time limit, unlimited lists, `any` or long files.');
    else console.log(`\nOn purpose? Say why on the line or the one above, e.g.  // ok(${worse[0].rule}): why`);
    process.exit(worse.length && !warnOnly ? 1 : 0);
  } catch (e) {
    if (changed) throw e;
    console.log(`::error::Could not compare with ${base}: ${e.message}`);
    process.exit(1);
  }
}
