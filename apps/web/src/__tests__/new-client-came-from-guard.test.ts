/**
 * "new client form is missing where it came from" (owner, 29 Dec 2026). "Came from" was on leads,
 * the client import and the client's page, but five forms where a studio adds a client never asked,
 * and nothing listed those forms. Here every place in the code that adds someone to the studio's
 * people is listed with whether it asks: a new one fails until it is, and a form that stops asking
 * fails too.
 * Run: pnpm -C apps/web test new-client-came-from-guard
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '../../../..');
const APP = 'apps/web/src/features';

/** The forms where the studio adds a client: each asks with the same questions. */
const STUDIO_FORMS = [
  `${APP}/jobs/components/JobCreateForm.tsx`,
  `${APP}/client-actions/AddClientDialog.tsx`,
  `${APP}/enrolment/components/select-student/NewFamilyForm.tsx`,
  `${APP}/enrolment/components/select-student/NewAdultForm.tsx`,
  `${APP}/finance/components/RecordAnyPaymentForm.tsx`,
  `${APP}/scheduling/components/BookForClientPanel.tsx`,
];

/** Code that adds a row to people, and where that person's answer comes from. */
const ADDS_PEOPLE: Record<string, string> = {
  [`${APP}/enrolment/onboardingService.ts`]: 'Add a student and enrolling someone new: the forms above',
  [`${APP}/people/service.ts`]: 'the plain service, used by no form',
  'supabase/functions/_shared/payments/record-standalone-payment.ts': 'Record a payment: the form above',
  'supabase/functions/_shared/prepare-booking-checkout.ts': 'a client books online; the studio books: the form above, then fillForBooking',
  'supabase/functions/create-enrolment-intake/index.ts': 'the client fills it in',
  'supabase/functions/_shared/known-email-enrolment.ts': 'the client fills it in',
  'supabase/functions/lead-trial-waiver/index.ts': "the client signs; a lead's answer follows them",
  'supabase/functions/_shared/payments/takbull/platform-hq-ledger.ts': "OpalSwift's own books",
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return ['__tests__', 'demo', 'node_modules', 'email-dist'].includes(f) ? [] : files(p);
    return /\.tsx?$/.test(f) && !/\.(d|test)\.tsx?$/.test(f) ? [p] : [];
  });
}
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
/** .from("people") … .insert( with nothing else between, or TenantDB.insert('people'. */
const INSERTS = /from\(\s*['"]people['"]\s*\)\s*\.(insert|upsert)\(|TenantDB\.(insert|upsert)\(\s*['"]people['"]/;

describe('every form where the studio adds a client asks where they came from', () => {
  it.each(STUDIO_FORMS)('%s', (path) => {
    expect(read(path)).toContain('<NewClientCameFrom');
    // Kept like everything else typed on it. Enrolment keeps its fields in StepSelectStudent.
    const keeps = path.includes('select-student') ? `${APP}/enrolment/components/StepSelectStudent.tsx` : path;
    expect(read(keeps)).toMatch(/restore:[\s\S]*?\bsetCameFrom\(/);
  });

  it('every place that adds someone to the studio is listed, with where their answer comes from', () => {
    const found = ['apps/web/src', 'supabase/functions']
      .flatMap((d) => files(join(ROOT, d)))
      .filter((p) => INSERTS.test(readFileSync(p, 'utf8')))
      .map((p) => relative(ROOT, p).split('\\').join('/'))
      .sort();
    expect(found, 'A new place adds a client. If the studio fills it in, use <NewClientCameFrom> and list the form; then list it here').toEqual(
      Object.keys(ADDS_PEOPLE).sort(),
    );
  });
});
