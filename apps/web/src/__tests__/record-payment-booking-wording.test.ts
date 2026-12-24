/**
 * Bug 24 Dec 2026 (workflow audit): the Diary's Record payment form said "Starts at the class
 * price" and, when confirming, "The enrolment is confirmed", for a booking at a studio that also
 * teaches classes. The form now hears what the payment is for: a booking gets the general words.
 * Run: pnpm -C apps/web test record-payment-booking-wording
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

const src = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8');

describe('Record payment on a booking never speaks of classes', () => {
  it('the Diary says the payment is for a booking, and the form then uses the general words', () => {
    const diary = src('pages/AdminAppointmentsPage.tsx');
    expect(diary.slice(diary.indexOf('<RecordPaymentModal'), diary.indexOf('/>', diary.indexOf('<RecordPaymentModal')))).toContain('forBooking');
    expect(src('features/finance/components/RecordPaymentModal.tsx')).toMatch(/const classes = teachesClasses && !forBooking/);
  });

  it('the general words name no class or enrolment', () => {
    const rp = (lang: typeof en) => lang.finance.record_payment as Record<string, unknown>;
    for (const k of ['amount_hint_general', 'confirm_success_general']) {
      expect(String(rp(en)[k])).not.toMatch(/class|enrol/i);
      expect(String(rp(he)[k])).not.toMatch(/שיעור|הרשמה/);
    }
  });
});
