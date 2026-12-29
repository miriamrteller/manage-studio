import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PaymentLogRowSchema } from '@shared/schemas';
import { PAYMENT_METHODS } from '@shared/paymentMethods';
import { payWayLines } from '@shared/payText';
import en from '@shared/i18n/copy-en.json';
import he from '@shared/i18n/copy-he.json';

// Bug: PayPal could be recorded (release #488) but Finance › Payments parsed every row with a
// schema that didn't know 'paypal', so one PayPal payment would stop the page loading. Payment
// reminder emails also left PayPal out of "How to pay".

describe('PayPal on Finance › Payments and in payment reminders', () => {
  it('a recorded PayPal payment is a valid payments row', () => {
    const schema = PaymentLogRowSchema.shape.payment_method;
    expect(schema.safeParse('paypal').success).toBe(true);
    for (const m of PAYMENT_METHODS) expect(schema.safeParse(m).success).toBe(true);
  });

  it('the stored list matches the database check', () => {
    const sql = readFileSync(
      resolve(__dirname, '../../../../supabase/migrations/20261227212613_payments_method_paypal.sql'),
      'utf8',
    );
    const values = [...sql.matchAll(/payment_method IN \(([^)]*)\)/g)].pop()![1].match(/'([^']+)'/g)!.map((v) => v.slice(1, -1));
    expect([...PAYMENT_METHODS].sort()).toEqual(values.sort());
  });

  it('the reminder lists PayPal with the studio’s PayPal.Me link', () => {
    expect(payWayLines({ accepts_paypal: true, paypal_me: 'https://paypal.me/mystudio' })).toEqual([
      { method: 'paypal', text: 'paypal.me/mystudio' },
    ]);
    expect(payWayLines({ accepts_paypal: false, paypal_me: 'mystudio' })).toEqual([]);
  });

  it('every way the reminder can list has its label in EN and HE', () => {
    for (const copy of [en, he] as Array<{ payment_reminder: Record<string, string> }>) {
      for (const m of ['bit', 'paypal', 'bank', 'cash', 'cheque']) expect(copy.payment_reminder[`way_${m}`]).toBeTruthy();
    }
  });

  it('the reminder reads every pay-ways column (PAY_WAYS_COLUMNS), not its own list', () => {
    const src = readFileSync(resolve(__dirname, '../../../../supabase/functions/_shared/payments/pay-text.ts'), 'utf8');
    expect(src).toMatch(/\.select\(PAY_WAYS_COLUMNS\)/);
  });
});
