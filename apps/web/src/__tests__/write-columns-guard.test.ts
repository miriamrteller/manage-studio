/**
 * Guard (prevention for #1300, 31 Dec 2026): every column the code SAVES must exist on its table.
 *
 * Quote emails were sent but never logged: send-notification inserted `recipient_family_member_id`
 * into notification_log, which never had that column. PostgREST refuses the whole row (400), and
 * the ignored `error` hid it. The select-columns guard (#974) only checked reads; this checks
 * `.from('<table>').insert({...})`, `.insert([{...}])`, `.update({...})` and `.upsert({...})`
 * wherever the object is written inline. Spreads (`...x`) and computed keys are skipped.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../../..');
const dirs = [resolve(root, 'apps/web/src'), resolve(root, 'supabase/functions')];
const types = readFileSync(resolve(root, 'packages/shared/src/database.types.ts'), 'utf8');

function columnsByTable(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const m of types.matchAll(/\n {6}([a-z_0-9]+): \{\n {8}Row: \{\n([\s\S]*?)\n {8}\}/g)) {
    const set = out.get(m[1]) ?? new Set<string>();
    for (const c of m[2].matchAll(/^ {10}([a-z_0-9]+)\??:/gm)) set.add(c[1]);
    out.set(m[1], set);
  }
  return out;
}

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== 'node_modules' && name !== 'email-dist') files(p, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec|d)\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

/** The top-level keys of the object literal that starts at `src[start] === '{'`. */
export function objectKeys(src: string, start: number): string[] {
  const keys: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let token = '';
  let expectKey = true;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = null;
      else if (depth === 1 && expectKey) token += ch;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{' || ch === '[' || ch === '(') { depth++; continue; }
    if (ch === '}' || ch === ']' || ch === ')') {
      depth--;
      if (depth === 0) {
        const t = token.trim();
        if (expectKey && /^[a-z_][a-z_0-9]*$/i.test(t)) keys.push(t); // shorthand last key
        return keys;
      }
      continue;
    }
    if (depth !== 1) continue;
    if (ch === ':' && expectKey) {
      const t = token.trim();
      if (/^[a-z_][a-z_0-9]*$/i.test(t)) keys.push(t);
      expectKey = false;
      token = '';
    } else if (ch === ',') {
      const t = token.trim();
      if (expectKey && /^[a-z_][a-z_0-9]*$/i.test(t)) keys.push(t); // shorthand `{ tenant_id, ... }`
      expectKey = true;
      token = '';
    } else if (expectKey) token += ch;
  }
  return keys;
}

const WRITE = /\.from\(\s*['"]([a-z_0-9]+)['"]\s*\)\s*\.(insert|update|upsert)\(\s*\[?\s*\{/g;
/** Tables the select guard already lists as known-missing (dead code). */
const KNOWN_MISSING_TABLES = new Set(['tranzila_tokens', 'bookings']);

describe('Every saved column exists (guard, prevention for #1300)', () => {
  it('reads object keys the way the guard needs', () => {
    const src = 'x({ a: 1, "b": f({ c: 2 }), d, ...e, g: [1, 2] })';
    expect(objectKeys(src, src.indexOf('{'))).toEqual(['a', 'b', 'd', 'g']);
  });

  it('every inline insert/update/upsert key is a column of its table', () => {
    const cols = columnsByTable();
    const bad: string[] = [];
    for (const file of dirs.flatMap((d) => files(d))) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(WRITE)) {
        const table = m[1];
        const known = cols.get(table);
        const where = `${relative(root, file)}:${text.slice(0, m.index).split('\n').length}`;
        if (!known) {
          if (!KNOWN_MISSING_TABLES.has(table)) bad.push(`${where}: no table "${table}" in database.types.ts`);
          continue;
        }
        const start = (m.index ?? 0) + m[0].length - 1;
        for (const key of objectKeys(text, start)) {
          if (!known.has(key)) bad.push(`${where}: ${table}.${key} does not exist`);
        }
      }
    }
    expect(bad, `Columns that don't exist (PostgREST refuses the row with 400):\n${bad.join('\n')}`).toEqual([]);
  });
});
