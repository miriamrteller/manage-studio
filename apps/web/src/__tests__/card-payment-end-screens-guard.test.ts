/**
 * Prevention for the 24 Dec 2026 bug (PR #930, test payment-successful-after-card): straight after
 * paying by card a client read "This enrolment has already been paid", because the one end screen
 * only had "already paid" wording and was used right after paying too.
 *
 * Why it wasn't caught: tests only checked that *a* screen appeared (by its key), never what it
 * says to someone who has just paid, and each card landing page had its own end text.
 *
 * This guard covers the whole kind:
 *  1. Every app file that learns a card payment's outcome (asks get-payment-status, or reads the
 *     provider's ?result= return) ends on the one shared screen: it renders PaymentSuccessful /
 *     EnrolmentPaymentSuccess, or hands the outcome up through an `onPaid` prop.
 *  2. No client-facing payment text (EN or HE) tells the payer it was "already paid".
 *  3. The signed-in class sign-up (EnrolmentStepper -> StepCheckout -> StepConfirmation) passes
 *     what the card was charged to its last step, which shows "Payment successful" and the amount
 *     (coordinator, 24 Dec 2026: it said only "Enrolment Successful!", with no payment or amount).
 * Run: pnpm -C apps/web test card-payment-end-screens-guard
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cardPaidFacts } from '../features/enrolment/lib/paidFacts';

const SRC = resolve(__dirname, '..');
const SKIPPED_DIRS = new Set(['node_modules', '__tests__', 'test', 'demo']);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return SKIPPED_DIRS.has(name) ? [] : sourceFiles(full);
    if (!/\.(ts|tsx)$/.test(name) || /\.test\.(ts|tsx)$/.test(name) || name.endsWith('.d.ts')) return [];
    return [full];
  });
}

/** Learns whether a card payment went through. */
export const LEARNS_OUTCOME = /['"]get-payment-status['"]|\bresult\s*===\s*['"](success|failed)['"]/;
/** Ends on the shared screen, or passes the outcome up to a page that does. */
export const ENDS_ON_SHARED_SCREEN = /<(PaymentSuccessful|EnrolmentPaymentSuccess)\b|\bonPaid\s*[:(]/;

describe('card payment end screens (bug 24 Dec 2026, PR #930)', () => {
  it('every page that learns a card outcome ends on the shared "Payment successful" screen', () => {
    const offenders = sourceFiles(SRC)
      .map((file) => relative(SRC, file).split('\\').join('/'))
      .filter((rel) => {
        const code = readFileSync(join(SRC, rel), 'utf8');
        return LEARNS_OUTCOME.test(code) && !ENDS_ON_SHARED_SCREEN.test(code);
      });
    expect(
      offenders,
      'Show the result with PaymentSuccessful (features/card-payments), or hand it up with onPaid',
    ).toEqual([]);
  });

  it('the check catches a page with its own end text', () => {
    const own = "if (result === 'success') return <p>{t('pages.pay.done')}</p>;";
    expect(LEARNS_OUTCOME.test(own) && !ENDS_ON_SHARED_SCREEN.test(own)).toBe(true);
    const shared = "if (result === 'success') return <PaymentSuccessful state=\"paid\" />;";
    expect(ENDS_ON_SHARED_SCREEN.test(shared)).toBe(true);
  });

  it('no payer-facing payment text says "already paid"', () => {
    // The places a client pays and sees the outcome. Studio-only texts (e.g. "The studio has
    // already recorded this payment") live elsewhere and are not shown after a client pays.
    const CLIENT_PAY_SECTIONS = [
      ['pages', 'enrol_pay'],
      ['pages', 'pay'],
      ['enrolment'],
      ['payment_successful'],
      ['payment_not_through'],
    ];
    const ALREADY_PAID = /already (been )?paid|כבר שול/i;
    const found: string[] = [];
    for (const lang of ['en', 'he']) {
      const all = JSON.parse(readFileSync(join(SRC, 'i18n', `${lang}.json`), 'utf8')) as Record<string, unknown>;
      for (const path of CLIENT_PAY_SECTIONS) {
        let node: unknown = all;
        for (const k of path) node = (node as Record<string, unknown> | undefined)?.[k];
        const walk = (n: unknown, at: string) => {
          if (typeof n === 'string') {
            if (ALREADY_PAID.test(n)) found.push(`${lang}:${at}`);
          } else if (n && typeof n === 'object') {
            for (const [k, v] of Object.entries(n)) walk(v, `${at}.${k}`);
          }
        };
        walk(node, path.join('.'));
      }
    }
    expect(found, 'Say "Payment successful" (and "Paid on <date>" later), never "already paid"').toEqual([]);
  });

  it('the sign-up\'s last step shows the card payment and its amount', () => {
    const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');
    const callers = sourceFiles(SRC)
      .map((file) => relative(SRC, file).split('\\').join('/'))
      .filter((rel) => /<StepConfirmation\b/.test(read(rel)));
    expect(callers.length).toBeGreaterThan(0);
    for (const rel of callers) {
      expect(read(rel), `${rel}: pass paid= (the card payment) to StepConfirmation`).toMatch(/<StepConfirmation[\s\S]*?\bpaid=/);
    }
    expect(read('features/enrolment/components/StepConfirmation.tsx')).toMatch(/<PaymentSuccessful\b/);
    expect(read('features/enrolment/components/StepCheckout.tsx')).toMatch(/onPaid=\{\(\) => onPaymentSuccess\(cardPaidFacts\(/);
  });

  it('only a real card charge counts as paid on that step', () => {
    const base = { amountMinor: 12000, currency: 'ILS', alreadyPaid: false, mockCompleted: false };
    expect(cardPaidFacts(base)).toEqual({ amountMinor: 12000, currency: 'ILS' });
    expect(cardPaidFacts({ ...base, amountMinor: 0 })).toBeNull();
    expect(cardPaidFacts({ ...base, alreadyPaid: true })).toBeNull();
    expect(cardPaidFacts({ ...base, mockCompleted: true })).toBeNull();
    expect(cardPaidFacts(null)).toBeNull();
  });
});
