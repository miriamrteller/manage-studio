/**
 * The email 2 weeks before a yearly plan renews: amount, date and how to cancel, once per
 * renewal; none for a cancelled plan, a switch to monthly, a monthly plan or a free renewal.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { planPaymentAgorot } from '@shared/platformPlan';
import { renewalReminderEmail, runRenewalReminders, type RenewalDue } from '../../../../supabase/functions/_shared/payments/takbull/platform-renewal-reminder';

const NOW = new Date('2027-03-01T08:00:00Z');
const YEAR = { billing_interval: 'year', pending_interval: null, cancel_at_period_end: false, renewal_reminder_for: null, founder: false, free_until: null, monthly_amount_agorot: null, card_last4: '4242' };

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});

function run(rows: Array<Record<string, unknown>>) {
  const fake = makeFakeSupabase({ studio_subscriptions: rows } as Record<string, Array<Record<string, unknown>>>);
  const sent: RenewalDue[] = [];
  return { fake, sent, go: () => runRenewalReminders(fake.client as never, { now: () => NOW, send: async (d) => { sent.push(d); } }) };
}

describe('yearly renewal reminder', () => {
  it('goes 14 days ahead, once, with the yearly amount and the card', async () => {
    const r = run([
      { tenant_id: 'a', ...YEAR, next_charge_on: '2027-03-15' },
      { tenant_id: 'later', ...YEAR, next_charge_on: '2027-03-16' },
    ]);
    expect(await r.go()).toEqual({ sent: 1 });
    expect(r.sent).toEqual([{ tenantId: 'a', renewsOn: '2027-03-15', amountAgorot: planPaymentAgorot('year'), last4: '4242' }]);
    expect(r.fake.db.tables.studio_subscriptions[0].renewal_reminder_for).toBe('2027-03-15');
    expect(await r.go()).toEqual({ sent: 0 });
  });

  it('a missed day still sends it before the renewal', async () => {
    const r = run([{ tenant_id: 'a', ...YEAR, next_charge_on: '2027-03-05' }]);
    expect(await r.go()).toEqual({ sent: 1 });
  });

  it('none for a cancelled plan, a switch to monthly, a monthly plan, or a free renewal', async () => {
    const r = run([
      { tenant_id: 'c', ...YEAR, cancel_at_period_end: true, next_charge_on: '2027-03-15' },
      { tenant_id: 's', ...YEAR, pending_interval: 'month', next_charge_on: '2027-03-15' },
      { tenant_id: 'm', ...YEAR, billing_interval: 'month', next_charge_on: '2027-03-15' },
      { tenant_id: 'f', ...YEAR, free_until: '2027-06-01', next_charge_on: '2027-03-15' },
    ]);
    expect(await r.go()).toEqual({ sent: 0 });
  });

  it('the email says the date, the amount and how to cancel, in English and Hebrew', () => {
    const en = renewalReminderEmail({ language: 'en', studioName: 'Lens', renewsOn: '2027-03-15', amountAgorot: 238800, last4: '4242', planUrl: 'https://x.test/admin/settings/payments' });
    expect(en.subject).toContain('renews on');
    expect(en.html).toMatch(/2,388/);
    expect(en.html).toContain('•••• 4242');
    expect(en.html).toContain('press Cancel plan before');
    const he = renewalReminderEmail({ language: 'he', studioName: 'Lens', renewsOn: '2027-03-15', amountAgorot: 238800, last4: null, planUrl: 'https://x.test' });
    expect(he.html).toContain('dir="rtl"');
    expect(he.html).toContain('הגדרות ← תשלום אונליין ← המנוי שלך ב-OpalSwift ולחצו על ביטול המנוי');
  });
});

describe('joining price ending (owner, 26 Dec 2026: "We email you before it changes")', () => {
  const MONTHLY = { ...YEAR, billing_interval: 'month', monthly_amount_agorot: 14_900, founder_price_ask: false };

  it('goes 14 days before the 3 months end, once, with the normal monthly price', async () => {
    const r = run([
      { tenant_id: 'j', ...MONTHLY, next_charge_on: '2027-03-15', joining_price_until: '2027-03-15' },
      { tenant_id: 'later', ...MONTHLY, next_charge_on: '2027-03-16', joining_price_until: '2027-03-16' },
      { tenant_id: 'cancelled', ...MONTHLY, cancel_at_period_end: true, next_charge_on: '2027-03-15', joining_price_until: '2027-03-15' },
    ]);
    expect(await r.go()).toEqual({ sent: 1 });
    expect(r.sent).toEqual([{ kind: 'joining_end', tenantId: 'j', renewsOn: '2027-03-15', amountAgorot: planPaymentAgorot('month'), last4: '4242' }]);
    expect(await r.go()).toEqual({ sent: 0 });
  });

  it('the email says when it ends, the normal price and how to cancel, in English and Hebrew', () => {
    const en = renewalReminderEmail({ kind: 'joining_end', language: 'en', studioName: 'Lens', renewsOn: '2027-03-15', amountAgorot: 22_900, last4: '4242', planUrl: 'https://x.test' });
    expect(en.subject).toContain('starting price ends on');
    expect(en.html).toMatch(/229/);
    expect(en.html).toContain('press Cancel plan before');
    const he = renewalReminderEmail({ kind: 'joining_end', language: 'he', studioName: 'Lens', renewsOn: '2027-03-15', amountAgorot: 22_900, last4: null, planUrl: 'https://x.test' });
    expect(he.subject).toContain('מחיר ההתחלה');
    expect(he.html).toContain('למחיר הרגיל');
  });
});
