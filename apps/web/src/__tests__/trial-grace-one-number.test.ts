/**
 * The booking grace after an unpaid trial is one number, TRIAL_GRACE_DAYS in
 * packages/shared/src/platformPlan.ts (owner, 31 Dec 2026: 28 days, the last pause step; it was 5
 * from 26 Dec, and 14 before).
 *
 * - The app, the trial emails and the database all get the date from bookingsCloseAfterTrial:
 *   provision-studio passes it to the database, which stores it in tenants.bookings_close_at.
 * - Texts say the date, not the number. Where a text does give a number of days after the
 *   trial ends (terms, website, help, docs), it must be one of PAUSE_STEP_DAYS.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PAUSE_STEP_DAYS, TRIAL_GRACE_DAYS, PLATFORM_TRIAL_DAYS } from '@shared/platformPlan';

const ROOT = join(__dirname, '../../../..');

function files(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    if (name === 'node_modules' || name === 'email-dist' || name === 'lawyer-pack') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p, exts));
    else if (exts.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

// "<n> days after the trial ends", "14 ימים אחרי סוף תקופת הניסיון", and the like.
const EN = /(\d+)\s*(?:-|\s)?days?\s+after\s+(?:the|your|its)?\s*(?:free\s+)?trial\s+(?:ends|ended|is over)/gi;
const HE = /(\d+)\s*(?:ימים|יום)\s+אחרי\s+(?:סוף\s+)?(?:תקופת\s+)?(?:ה)?ניסיון/g;

describe('one booking grace number (trial-grace-one-number)', () => {
  it('the grace is the owner’s 28 days (the last pause step), and the trial stays 14', () => {
    expect(TRIAL_GRACE_DAYS).toBe(28);
    expect(PLATFORM_TRIAL_DAYS).toBe(14);
  });

  it('the database gets the date the app computes (no second rule)', () => {
    const provision = readFileSync(join(ROOT, 'supabase/functions/_shared/provision-studio.ts'), 'utf8');
    expect(provision).toMatch(/bookingsCloseAfterTrial\(/);
    const plan = readFileSync(join(ROOT, 'packages/shared/src/platformPlan.ts'), 'utf8');
    expect(plan).toMatch(/TRIAL_GRACE_DAYS \* 86_400_000/);
    // No function works the grace out by hand.
    for (const f of files(join(ROOT, 'supabase/functions'), ['.ts'])) {
      const src = readFileSync(f, 'utf8');
      expect(src, relative(ROOT, f)).not.toMatch(/bookings_?[cC]lose_?[aA]t[^\n]*(?:\+|interval)[^\n]*\d+\s*\*?\s*(?:86_?400|day)/);
    }
  });

  // The pause steps (7, 14, 28 days) are the only numbers a text may give after the trial.
  it('every text that names the number of days after the trial uses PAUSE_STEP_DAYS', () => {
    const scanned = [
      ...files(join(ROOT, 'apps/web/src/i18n'), ['.json']),
      ...files(join(ROOT, 'packages/shared/src/i18n'), ['.json']),
      ...files(join(ROOT, 'apps/marketing/public'), ['.html']),
      ...files(join(ROOT, 'docs/legal'), ['.md']),
      ...files(join(ROOT, 'docs/help'), ['.md']),
    ].filter((f) => !f.endsWith('AWAITING-LAWYER-REVIEW.md'));
    const wrong: string[] = [];
    for (const f of scanned) {
      const text = readFileSync(f, 'utf8');
      for (const re of [EN, HE]) {
        for (const m of text.matchAll(re)) {
          const n = Number(m[1]);
          if (!(Object.values(PAUSE_STEP_DAYS) as number[]).includes(n)) wrong.push(`${relative(ROOT, f)}: "${m[0]}"`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('the patterns catch the wording they guard', () => {
    expect('stop taking new bookings 14 days after the trial ends'.match(EN)?.length).toBe(1);
    expect('14 ימים אחרי סוף תקופת הניסיון'.match(HE)?.length).toBe(1);
  });
});
