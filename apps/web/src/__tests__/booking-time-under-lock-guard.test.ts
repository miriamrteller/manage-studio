/**
 * A booking's time is only ever saved under the studio's lock (bugs found on 1 Jan 2027: moving a
 * booking, and a late payment bringing one back, checked for clashes and then saved in separate
 * calls, so two people could get one time).
 *
 * New bookings (create_scheduling_hold), moves (move_booking) and late payments
 * (take_back_released_booking) check and save in one database function that takes
 * pg_advisory_xact_lock. This fails when new code saves booked_starts_at another way: from an Edge
 * Function or the app with .insert/.update/.upsert, or from a database function without the lock.
 * A case that is meant goes in ALLOWED with why.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '../../../..');

/** Writes that don't need the lock, and why. */
const ALLOWED: Record<string, string> = {
  'supabase/functions/_shared/prepare-booking-checkout.ts':
    'Saves the time of a hold that create_scheduling_hold already took under the lock; one hold makes one booking.',
  'apps/web/src/features/jobs/services/jobService.ts':
    "Projects and shoots: no clash check at all, as today. Whether they should be kept apart is the owner's choice (asked 1 Jan 2027).",
  'public.job_insert': 'Projects and shoots, for create_job and convert_lead_to_job (see jobService.ts).',
};

function walk(dir: string, keep: (p: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === 'node_modules' || name === 'email-dist' || name === '__tests__') continue;
      walk(p, keep, out);
    } else if (keep(p)) {
      out.push(p);
    }
  }
  return out;
}

/** Files where an insert, update or upsert on engagements names booked_starts_at. */
function codeWritingBookingTimes(): string[] {
  const files = [
    ...walk(join(ROOT, 'supabase/functions'), (p) => p.endsWith('.ts') && !/\.test\.ts$/.test(p)),
    ...walk(join(ROOT, 'apps/web/src'), (p) => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p)),
  ];
  const found = new Set<string>();
  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/from\((["'])engagements\1\)\s*\.(insert|update|upsert)\(\s*\{/g)) {
      const start = (m.index ?? 0) + m[0].length;
      let depth = 1;
      let i = start;
      while (i < src.length && depth > 0) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') depth--;
        i++;
      }
      if (/\bbooked_starts_at\s*:/.test(src.slice(start, i))) found.add(relative(ROOT, file));
    }
  }
  return [...found].sort();
}

/** Latest definition of every database function: does it save booked_starts_at, and take the lock? */
function databaseFunctionsWritingBookingTimes(): { unlocked: string[]; all: string[] } {
  const dir = join(ROOT, 'supabase/migrations');
  const latest = new Map<string, { writes: boolean; locked: boolean }>();
  const head = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:(public|private)\.)?"?([a-z_0-9]+)"?\s*\(/gi;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(dir, file), 'utf8');
    for (const m of sql.matchAll(head)) {
      const start = (m.index ?? 0) + m[0].length;
      const as = /AS\s+(\$[a-z_]*\$)/i.exec(sql.slice(start, start + 3000));
      if (!as) continue;
      const bodyStart = start + as.index + as[0].length;
      const body = sql.slice(bodyStart, sql.indexOf(as[1], bodyStart)).replace(/--[^\n]*/g, '');
      const writes =
        /UPDATE\s+(?:public\.)?engagements\b[\s\S]*?\bSET\b[^;]*\bbooked_starts_at\s*=/i.test(body) ||
        /INSERT\s+INTO\s+(?:public\.)?engagements\s*\([^)]*\bbooked_starts_at\b/i.test(body);
      latest.set(`${(m[1] ?? 'public').toLowerCase()}.${m[2].toLowerCase()}`, {
        writes,
        locked: /pg_advisory_xact_lock\s*\(\s*hashtext\s*\(/i.test(body),
      });
    }
  }
  const all = [...latest].filter(([, f]) => f.writes).map(([n]) => n).sort();
  return { all, unlocked: all.filter((n) => !latest.get(n)!.locked && !ALLOWED[n]) };
}

describe('a booking time is only saved under the studio lock', () => {
  it('the app and Edge Functions never save booked_starts_at directly', () => {
    const unlisted = codeWritingBookingTimes().filter((f) => !ALLOWED[f]);
    expect(unlisted, 'save the time through a locked database function, or add it to ALLOWED with why').toEqual([]);
  });

  it('every database function that saves booked_starts_at takes the studio lock', () => {
    expect(databaseFunctionsWritingBookingTimes().unlocked).toEqual([]);
  });

  it('the locked functions are really seen (the check is not blind)', () => {
    const { all } = databaseFunctionsWritingBookingTimes();
    expect(all).toContain('public.move_booking');
    expect(codeWritingBookingTimes()).toContain('supabase/functions/_shared/prepare-booking-checkout.ts');
  });

  it('every ALLOWED entry still writes a booking time (no stale reasons)', () => {
    const code = codeWritingBookingTimes();
    const { all } = databaseFunctionsWritingBookingTimes();
    const stale = Object.keys(ALLOWED).filter((k) => !code.includes(k) && !all.includes(k));
    expect(stale).toEqual([]);
  });
});
