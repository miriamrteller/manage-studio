/**
 * A missing date never quietly becomes "today" (prevention for the bug "quote balance with no
 * project date got an overdue reminder", 27 Dec 2026, PR #1112).
 *
 * accept_quote() wrote GREATEST(COALESCE(v_shoot_date, v_today), v_today): with no project date
 * the balance fell due the day the client accepted, and the daily reminder job emailed an
 * "overdue" reminder the next morning, for a date nobody chose. It was not caught because the
 * quotes test pinned "due today" as the intended result and nothing tied a due date to what the
 * reminder job does with it. A payment's due date drives reminders, so it must be a date someone
 * chose (the studio, the quote, the booking) or nothing.
 *
 * This checks the whole kind, not this one case: the newest definition of every SQL function
 * that writes job_payment_requests, and every app and Edge Function file, must not fill a
 * missing date with today.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '../../../..');
const MIGRATIONS = join(ROOT, 'supabase/migrations');

/** COALESCE(<a date>, today) in SQL: a missing date turned into today. */
const SQL_DATE_OR_TODAY =
  /COALESCE\(\s*[\w.]*(?:date|starts_at)\b[^,;]*,\s*(?:v_today|current_date|CURRENT_DATE|now\(\)|\(now\(\)[^)]*\)::date)\s*\)/i;

/** dueDate ?? today() and the like in TS: a missing due date turned into today. */
const TS_DUE_OR_TODAY =
  /due_?[dD]ate\b[^\n;]*(?:\?\?|\|\|)\s*(?:today\(\)|studioDate\(\)|todayIso\b|new Date\(\)|ctx\.now\(\))/;

/** The newest body of every SQL function, by name. */
function latestFunctions(): Map<string, { file: string; body: string }> {
  const latest = new Map<string, { file: string; body: string }>();
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(MIGRATIONS, file), 'utf8');
    for (const m of sql.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?(\w+)\s*\(/gi)) {
      const open = sql.indexOf('$$', m.index);
      const close = open < 0 ? -1 : sql.indexOf('$$', open + 2);
      if (close > 0) latest.set(m[1], { file, body: sql.slice(m.index, close) });
    }
  }
  return latest;
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'email-dist' || name === '__tests__') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

describe('a missing date never becomes today', () => {
  it('catches the original bug', () => {
    expect(SQL_DATE_OR_TODAY.test('v_balance_due := GREATEST(COALESCE(v_shoot_date, v_today), v_today);')).toBe(true);
    expect(TS_DUE_OR_TODAY.test("due_date: dueDate ?? today(),")).toBe(true);
    // A real fallback that is not a date is fine.
    expect(SQL_DATE_OR_TODAY.test('paid_at = COALESCE(NEW.paid_at, now())')).toBe(false);
  });

  it('no SQL function that writes payments due fills a missing date with today', () => {
    const offenders: string[] = [];
    for (const [fn, { file, body }] of latestFunctions()) {
      if (!/job_payment_requests/i.test(body)) continue;
      if (SQL_DATE_OR_TODAY.test(body)) offenders.push(`${fn} (${file})`);
    }
    expect(offenders).toEqual([]);
  });

  it('no app or Edge Function code fills a missing due date with today', () => {
    const offenders: string[] = [];
    for (const dir of ['apps/web/src', 'supabase/functions', 'packages/shared/src']) {
      for (const file of sourceFiles(join(ROOT, dir))) {
        readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
          if (TS_DUE_OR_TODAY.test(line)) offenders.push(`${relative(ROOT, file)}:${i + 1}`);
        });
      }
    }
    expect(offenders).toEqual([]);
  });
});
