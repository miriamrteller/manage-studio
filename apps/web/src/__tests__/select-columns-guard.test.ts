/**
 * Guard (prevention for #974, 25 Dec 2026): every column the web app asks PostgREST for
 * must exist on that table or view in the generated types.
 *
 * "Ask for a payment" selected `people.phone`, which doesn't exist. PostgREST answers
 * 400 for an unknown column, a type cast hid the mistake from tsc, and the error was
 * ignored, so nobody noticed. The same mistake was in Book for a client and Ask
 * OpalSwift (`people.phone`) and in deleting a lead (`job_details.id`).
 *
 * Scope: the web app and the Edge Functions, `.from('<table>').select('<columns>')` where the columns are written inline
 * (quotes, or a template whose `${…}` parts are left out). Embedded relations
 * `rel(...)`, aliases `alias:col`, `rel!fk(...)` and `*` are understood. Columns
 * inside an embed aren't checked here (the embedded table isn't always named).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../../../..');
const dirs = [resolve(root, 'apps/web/src'), resolve(root, 'supabase/functions')];
const types = readFileSync(resolve(root, 'packages/shared/src/database.types.ts'), 'utf8');

/** Table or view name -> its Row columns. */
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
      if (name !== 'node_modules') files(p, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec|d)\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

/** The top-level items of a select list (commas inside an embed's brackets don't split). */
export function topLevelItems(select: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of select) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else if (depth === 0) cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Column (or relation) name of one top-level item: `alias:col::text` -> col, `rel!fk` -> rel. */
export function itemName(item: string): string | null {
  if (item === '*' || item.startsWith('...')) return null;
  const name = item.split('::')[0].split(':').pop()!.split('!')[0].trim();
  return name && name !== 'count' ? name : null;
}

/**
 * Known, listed in the prevention PR, not called by anything live:
 * - tranzila_tokens: the Tranzila provider is registered but no studio can choose it, and its table was never created.
 * - bookings: booking-expiry-sweep is deployed but never scheduled or called (holds expire in expire-scheduling-holds).
 * Remove a line when that code is fixed or deleted. Never add one to get a PR through.
 */
const KNOWN_MISSING_TABLES = new Set(['tranzila_tokens', 'bookings']);

const SELECT = /\.from\(\s*['"]([a-z_0-9]+)['"]\s*\)\s*\.select\(\s*(?:'([^']*)'|"([^"]*)"|`([^`]*)`)/g;

describe('Every selected column exists (guard, prevention for #974)', () => {
  it('reads the generated types', () => {
    const cols = columnsByTable();
    expect(cols.get('people')?.has('email')).toBe(true);
    expect(cols.get('people')?.has('phone')).toBe(false);
  });

  it('splits select lists the way PostgREST does', () => {
    expect(topLevelItems('id, name, people(name, email), x:rel!fk(a, b(c))')).toEqual(['id', 'name', 'people', 'x:rel!fk']);
    expect(itemName('total:amount_minor::text')).toBe('amount_minor');
    expect(itemName('payment:payments!job_payment_requests_payment_id_fkey')).toBe('payments');
    expect(itemName('*')).toBeNull();
  });

  it('every inline .from(t).select(...) column is on table t (or names a relation)', () => {
    const cols = columnsByTable();
    const bad: string[] = [];
    for (const file of dirs.flatMap((d) => files(d))) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(SELECT)) {
        const table = m[1];
        const select = (m[2] ?? m[3] ?? m[4] ?? '').replace(/\$\{[^}]*\}/g, '');
        const known = cols.get(table);
        const where = relative(root, file);
        if (!known) {
          if (KNOWN_MISSING_TABLES.has(table)) continue;
          bad.push(`${where}: no table or view "${table}" in database.types.ts`);
          continue;
        }
        for (const item of topLevelItems(select)) {
          const name = itemName(item);
          if (!name || known.has(name) || cols.has(name)) continue;
          bad.push(`${where}: ${table}.${name} does not exist`);
        }
      }
    }
    expect(bad, `Columns that don't exist (PostgREST answers 400):\n${bad.join('\n')}`).toEqual([]);
  });
});
