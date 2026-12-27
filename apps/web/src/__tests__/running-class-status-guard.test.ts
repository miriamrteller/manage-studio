/**
 * Prevention for two bugs found on 27 Dec 2026:
 *  - HQ (Classes off) still saw "Class reminders": its only open enrolment was on a cancelled
 *    class, and the "open class enrolments" check never looked at the class's status.
 *  - A class marked Full would get no morning reminder or "No class" notice, and its booked trials
 *    dropped off the Leads page: those queries picked only classes with status 'active'.
 *
 * Why they weren't caught: "a class that still runs" was never one rule. Each query wrote its own
 * status filter ('active' only, or none at all), and no test asked what happens to a full or
 * cancelled class. The rule now lives once, in RUNNING_CLASS_STATUSES (packages/shared).
 *
 * This guard covers the kind: every query on offerings that filters by status, in the app and in
 * the Edge Functions, must either use RUNNING_CLASS_STATUSES, leave out only cancelled ones
 * (`.neq('status', 'cancelled')`, the same rule), or be listed below with the reason it must pick
 * 'active' only. A filter on a status offerings can't have fails at once.
 * Run: pnpm -C apps/web test running-class-status-guard
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OfferingSchema } from '@shared/schemas';
import { RUNNING_CLASS_STATUSES } from '@shared/enrolmentStatuses';

const REPO = resolve(__dirname, '../../../..');
const ROOTS = ['apps/web/src', 'supabase/functions'];

/**
 * Queries that pick 'active' only on purpose: each offers the class or package to someone new,
 * and a class marked Full takes no one new. File -> how many such queries, and why.
 */
const ACTIVE_ONLY: Record<string, { count: number; why: string }> = {
  'apps/web/src/features/jobs/services/jobService.ts': { count: 1, why: 'packages offered when booking a new job' },
  'apps/web/src/features/crm/services/leadFormsService.ts': { count: 1, why: "a lead form's pre-selected class or package" },
  'apps/web/src/features/quotes/services/quoteService.ts': { count: 1, why: 'packages offered on a new quote' },
  'supabase/functions/crm-lead-capture/index.ts': { count: 3, why: 'classes and packages a new enquiry can pick' },
  'supabase/functions/_shared/enrol-reminder-send.ts': { count: 2, why: 'reminders inviting leads to enrol' },
};

/**
 * Listed, not changed (27 Dec 2026): filters on 'archived', which offerings never have, so cancelled
 * classes are listed too. Kept so a saved choice still shows; sent to the owner as a question.
 */
const KNOWN_ODD: Record<string, string> = {
  'apps/web/src/features/auto-emails/autoEmailService.ts': ".neq('status', 'archived')",
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return ['__tests__', 'email-dist', 'node_modules'].includes(entry.name) ? [] : sourceFiles(path);
    }
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** Each `.from('offerings')` query chain in a file, up to its end. */
function offeringQueries(source: string): string[] {
  const out: string[] = [];
  const start = /\.from\(\s*['"]offerings['"]\s*\)/g;
  for (let m = start.exec(source); m; m = start.exec(source)) {
    let chain = source.slice(m.index + m[0].length).split(';')[0];
    const next = chain.search(/\.from\(/);
    if (next >= 0) chain = chain.slice(0, next);
    out.push(chain);
  }
  return out;
}

const STATUS_FILTER = /\.(eq|neq|in)\(\s*['"]status['"]\s*,\s*([^)]*)\)/g;

const found = ROOTS.flatMap((root) =>
  sourceFiles(join(REPO, root)).flatMap((path) =>
    offeringQueries(readFileSync(path, 'utf8')).flatMap((chain) =>
      [...chain.matchAll(STATUS_FILTER)].map((f) => ({ file: relative(REPO, path), op: f[1], value: f[2].trim() })),
    ),
  ),
);

describe('which classes still run is one rule', () => {
  it('a running class is every status but cancelled', () => {
    const all = OfferingSchema.shape.status.removeDefault().options;
    expect([...RUNNING_CLASS_STATUSES].sort()).toEqual(all.filter((s) => s !== 'cancelled').sort());
  });

  it('the scan finds the queries it should', () => {
    expect(found.some((f) => f.file.endsWith('run-class-reminders/index.ts'))).toBe(true);
    expect(found.some((f) => f.file.endsWith('_shared/trial-booking.ts'))).toBe(true);
  });

  it('every status filter on offerings uses the shared rule, or is listed with its reason', () => {
    const activeOnly: Record<string, number> = {};
    const wrong: string[] = [];
    for (const f of found) {
      if (f.op === 'in' && f.value === '[...RUNNING_CLASS_STATUSES]') continue;
      if (f.op === 'neq' && /^['"]cancelled['"]$/.test(f.value)) continue;
      if (f.op === 'eq' && /^['"]active['"]$/.test(f.value)) {
        activeOnly[f.file] = (activeOnly[f.file] ?? 0) + 1;
        continue;
      }
      if (KNOWN_ODD[f.file] === `.${f.op}('status', ${f.value.replace(/"/g, "'")})`) continue;
      wrong.push(`${f.file}: .${f.op}('status', ${f.value})`);
    }
    expect(wrong, 'Use [...RUNNING_CLASS_STATUSES] (or .neq(\'status\', \'cancelled\')) for classes that still run').toEqual([]);
    const unlisted = Object.entries(activeOnly)
      .filter(([file, count]) => ACTIVE_ONLY[file]?.count !== count)
      .map(([file, count]) => `${file}: ${count} 'active'-only quer${count === 1 ? 'y' : 'ies'}`);
    expect(
      unlisted,
      "A full class still runs: use [...RUNNING_CLASS_STATUSES], or list the file in ACTIVE_ONLY with why it must offer 'active' classes only",
    ).toEqual([]);
  });

  it('the lists name only files that still need them', () => {
    const files = new Set(found.map((f) => f.file));
    for (const file of [...Object.keys(ACTIVE_ONLY), ...Object.keys(KNOWN_ODD)]) expect(files, file).toContain(file);
  });
});
