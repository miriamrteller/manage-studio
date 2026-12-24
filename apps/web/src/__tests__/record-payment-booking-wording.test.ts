/**
 * Bug 24 Dec 2026 (workflow audit): the Record payment form is used for classes, bookings and
 * payments due, but on a booking it said "Starts at the class price" and, when confirming,
 * "The enrolment is confirmed". Its words must fit every kind of payment.
 * Run: pnpm -C apps/web test record-payment-booking-wording
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

describe('Record payment speaks for every kind of payment', () => {
  it('its hint and confirmation name no class or enrolment', () => {
    const src = readFileSync(join(__dirname, '../features/finance/components/RecordPaymentModal.tsx'), 'utf8');
    expect(src).toContain("t('finance.record_payment.any.amount_hint')");
    expect(en.finance.record_payment.any.amount_hint).not.toMatch(/class|enrol/i);
    expect(en.finance.record_payment.confirm_success).not.toMatch(/class|enrol/i);
    expect(he.finance.record_payment.any.amount_hint).not.toMatch(/שיעור|הרשמה/);
    expect(he.finance.record_payment.confirm_success).not.toMatch(/שיעור|הרשמה/);
  });
});
