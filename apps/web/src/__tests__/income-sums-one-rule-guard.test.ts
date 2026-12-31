/**
 * Income is added up by one rule (refund totals bug, 31 Dec 2026). A full refund marks the payment
 * 'refunded' and adds its own minus row, so a sum must count every row where money moved: the
 * Finance total counted only 'succeeded' and 'partially_refunded' and showed ₪500 refunded in full
 * as -₪500. The list was copied by hand into each sum, and one copy was short.
 *
 * The list lives once, as ACCOUNTANT_EXPORT_STATUSES in packages/shared/src/vatPeriodSummary.ts.
 * SQL can't import it, so this checks the newest definition of every SQL function that adds up
 * payments' total_amount_minor, and every app or server file that adds it up in code.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACCOUNTANT_EXPORT_STATUSES } from '@shared/vatPeriodSummary';

const ROOT = join(__dirname, '../../../..');
const MIGRATIONS = join(ROOT, 'supabase/migrations');
const MONEY_MOVED = [...ACCOUNTANT_EXPORT_STATUSES].sort();

/** Files that add up payments in code for another reason, with why. */
const ON_PURPOSE: Record<string, string> = {
  // Removed by the fix for "a part refund makes a month look unpaid" (31 Dec 2026), which follows.
  'supabase/functions/_shared/payments/period-paid.ts': 'known bug, fixed in the next PR',
};

/** SQL functions and views that add up payments for another reason, with why. */
const SQL_ON_PURPOSE: Record<string, string> = {
  // Removed by the fix for "a part refund makes a month look unpaid" (31 Dec 2026), which follows.
  enrolment_month_balances: 'known bug, fixed in the next PR',
};

/** The newest body of every SQL function and view, by name. */
function latestDefinitions(): Map<string, { file: string; body: string }> {
  const out = new Map<string, { file: string; body: string }>();
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(MIGRATIONS, file), 'utf8');
    for (const m of sql.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.|private\.)?(\w+)\s*\(/gi)) {
      const open = sql.indexOf('$$', m.index);
      if (open < 0) continue;
      out.set(m[1], { file, body: sql.slice(m.index, sql.indexOf('$$', open + 2)) });
    }
    for (const m of sql.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?VIEW\s+(?:public\.|private\.)?(\w+)/gi)) {
      out.set(m[1], { file, body: sql.slice(m.index, sql.indexOf(';', m.index)) });
    }
  }
  return out;
}

/** Each sum of payments' total_amount_minor in a body, with the statuses its WHERE names. */
function paymentSums(body: string): string[][] {
  const out: string[][] = [];
  for (const m of body.matchAll(/sum\s*\(\s*(?:\w+\.)?total_amount_minor/gi)) {
    const after = body.slice(m.index);
    const from = after.search(/\bFROM\s+(?:public\.)?payments\b/i);
    const stop = after.search(/;/);
    if (from < 0 || (stop >= 0 && stop < from)) continue;
    const rest = after.slice(from);
    const end = rest.search(/\bGROUP\s+BY\b|\)\s*,\s*0\s*\)|\bUNION\b/i);
    const where = end < 0 ? rest : rest.slice(0, end);
    const list = where.match(/status\s+IN\s*\(([^)]*)\)/i)?.[1] ?? where.match(/status\s*=\s*('[a-z_]+')/i)?.[1] ?? '';
    out.push([...list.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]).sort());
  }
  return out;
}

/** App and server files (not tests) that add up total_amount_minor in code. */
function codeSums(): string[] {
  const out: string[] = [];
  for (const dir of ['apps/web/src', 'supabase/functions', 'packages/shared/src']) {
    for (const f of readdirSync(join(ROOT, dir), { recursive: true }) as string[]) {
      const path = `${dir}/${f}`;
      if (!/\.(ts|tsx|mjs)$/.test(f) || /email-dist|__tests__|\.test\.|database\.types|\.d\.ts$|\/demo\/[^/]*\.generated\./.test(path)) continue;
      const src = readFileSync(join(ROOT, path), 'utf8');
      if (/(reduce\([^;]*?total_amount_minor|\+=\s*[\w.]*total_amount_minor)/s.test(src)) out.push(path);
    }
  }
  return out.sort();
}

describe('income is added up by one rule', () => {
  it('every SQL sum of payments (functions and views) counts every row where money moved', () => {
    const wrong: string[] = [];
    let seen = 0;
    for (const [fn, { file, body }] of latestDefinitions()) {
      for (const list of paymentSums(body)) {
        seen += 1;
        if (SQL_ON_PURPOSE[fn]) continue;
        if (list.join() !== MONEY_MOVED.join()) wrong.push(`${fn} (${file}): ${list.join(', ') || 'no status list'}`);
      }
    }
    expect(seen).toBeGreaterThan(0); // the scan still finds studio_paid_between
    expect(wrong).toEqual([]);
  });

  it('every sum in code uses the shared list (or its exact copy where a file has no imports)', () => {
    const wrong = codeSums().filter((path) => {
      if (ON_PURPOSE[path]) return false;
      const src = readFileSync(join(ROOT, path), 'utf8');
      // A file that only adds up rows it was given names no status at all.
      const statuses = [...src.matchAll(/['"](succeeded|partially_refunded|refunded|disputed)['"]/g)];
      if (statuses.length === 0) return false;
      if (src.includes('ACCOUNTANT_EXPORT_STATUSES')) return false;
      const copy = src.match(/\[\s*((?:['"][a-z_]+['"]\s*,?\s*)+)\]/g) ?? [];
      return !copy.some((c) => [...c.matchAll(/['"]([a-z_]+)['"]/g)].map((x) => x[1]).sort().join() === MONEY_MOVED.join());
    });
    expect(wrong).toEqual([]);
  });

  it('each on-purpose entry still exists, still sums, and is still short', () => {
    const sums = codeSums();
    for (const path of Object.keys(ON_PURPOSE)) expect(sums).toContain(path);
    const defs = latestDefinitions();
    for (const name of Object.keys(SQL_ON_PURPOSE)) {
      const lists = paymentSums(defs.get(name)?.body ?? '');
      expect(lists.length).toBeGreaterThan(0);
      // Once it uses the shared list, take it off SQL_ON_PURPOSE.
      expect(lists.some((l) => l.join() !== MONEY_MOVED.join())).toBe(true);
    }
  });
});
