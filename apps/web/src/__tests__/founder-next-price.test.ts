/**
 * A founder's next price (owner, 29 Dec 2026: "decide near the end, offer soft step up").
 * The owner is asked 30 days before a founder price ends, the founder is told 14 days before
 * (the soft step if nothing was chosen), and a founder is never charged a price they weren't told.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import {
  FOUNDER_SOFT_STEP_DEFAULT,
  founderNextPrice,
  founderPriceAtCharge,
  founderPriceChangeAllowed,
  founderShownStep,
  founderSoftStep,
  PLAN_PRICE_AGOROT,
} from '@shared/platformPlan';
import { planAfterCharge } from '../../../../supabase/functions/_shared/payments/takbull/platform-billing-settle';
import {
  founderNextEmail,
  founderOwnerEmail,
  runFounderPrices,
  type FounderDue,
  type FounderOwnerDue,
} from '../../../../supabase/functions/_shared/payments/takbull/platform-founder-price';
import { runRenewalReminders } from '../../../../supabase/functions/_shared/payments/takbull/platform-renewal-reminder';

const NORMAL = PLAN_PRICE_AGOROT.month;
const FOUNDER = 9_900;
const STEP = { agorot: 14_900, months: 3, ask: false };

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});

describe('the rules', () => {
  it('a next price is never the normal price or more, and needs a length', () => {
    expect(founderNextPrice({ agorot: NORMAL, months: 3, ask: false })).toEqual({ agorot: null, months: null, ask: false });
    expect(founderNextPrice({ agorot: NORMAL + 100, months: 3, ask: true })).toEqual({ agorot: null, months: null, ask: false });
    expect(founderNextPrice({ agorot: 14_900, months: null, ask: false }).agorot).toBeNull();
    expect(founderNextPrice(STEP)).toEqual(STEP);
  });

  it('the soft step is the saved one, else the default', () => {
    expect(founderSoftStep(null)).toEqual({ ...FOUNDER_SOFT_STEP_DEFAULT, ask: false });
    expect(founderSoftStep({ step_agorot: 12_900, step_months: 2 })).toEqual({ agorot: 12_900, months: 2, ask: false });
  });

  it('once told, a price can only go down (or stay the same for longer)', () => {
    expect(founderPriceChangeAllowed(null, { agorot: null, months: null, ask: false })).toBe(true);
    expect(founderPriceChangeAllowed(STEP, { agorot: 12_900, months: 3, ask: false })).toBe(true);
    expect(founderPriceChangeAllowed(STEP, { agorot: 14_900, months: 6, ask: false })).toBe(true);
    expect(founderPriceChangeAllowed(STEP, { agorot: 14_900, months: 1, ask: false })).toBe(false);
    expect(founderPriceChangeAllowed(STEP, { agorot: 19_900, months: 3, ask: false })).toBe(false);
    expect(founderPriceChangeAllowed(STEP, { agorot: null, months: null, ask: false })).toBe(false);
    expect(founderPriceChangeAllowed({ agorot: null, months: null, ask: false }, STEP)).toBe(true);
  });
});

describe('the charge when a founder price ends', () => {
  const base = { monthlyAmountAgorot: FOUNDER, joiningPriceUntil: '2027-04-15', founderPriceAsk: true, nextPrice: STEP, nextPriceToldFor: '2027-04-15' };

  it('before the end, or not a founder: the usual rules', () => {
    expect(founderPriceAtCharge(base, '2027-03-15')).toBeNull();
    expect(founderPriceAtCharge({ ...base, founderPriceAsk: false }, '2027-04-15')).toBeNull();
  });

  it('told the soft step: it starts, then the normal price', () => {
    expect(founderPriceAtCharge(base, '2027-04-15')).toEqual({
      overrideAgorot: 14_900, monthlyAmountAgorot: 14_900, joiningPriceUntil: '2027-07-15', founderPriceAsk: false, clearNext: true,
    });
  });

  it('told "keep it, ask me again": the same price runs on and the owner is asked again', () => {
    const r = founderPriceAtCharge({ ...base, nextPrice: { agorot: FOUNDER, months: 3, ask: true } }, '2027-04-15');
    expect(r).toMatchObject({ overrideAgorot: FOUNDER, joiningPriceUntil: '2027-07-15', founderPriceAsk: true });
  });

  it('told the normal price: the normal price', () => {
    const r = founderPriceAtCharge({ ...base, nextPrice: { agorot: null, months: null, ask: false } }, '2027-04-15');
    expect(r).toMatchObject({ overrideAgorot: null, monthlyAmountAgorot: null, joiningPriceUntil: null, founderPriceAsk: false });
  });

  it('never told: the founder price runs one more month, never a price they weren\'t told', () => {
    const r = founderPriceAtCharge({ ...base, nextPriceToldFor: null }, '2027-04-15');
    expect(r).toEqual({ overrideAgorot: FOUNDER, monthlyAmountAgorot: FOUNDER, joiningPriceUntil: '2027-05-15', founderPriceAsk: true, clearNext: false });
  });

  it('the saved-card charge and its later payment notice both apply it', () => {
    const sub = {
      billing_interval: 'month' as const, pending_interval: null, monthly_amount_agorot: FOUNDER, joining_price_until: '2027-04-15',
      founder_price_ask: true, next_price_agorot: 14_900, next_price_months: 3, next_price_ask: false, next_price_told_for: '2027-04-15',
    };
    const plan = planAfterCharge(sub, '2027-04-15');
    expect(plan.overrideAgorot).toBe(14_900);
    expect(plan.switched).toMatchObject({ monthly_amount_agorot: 14_900, joining_price_until: '2027-07-15', founder_price_ask: false, next_price_told_for: null, owner_asked_for: null });
    expect(planAfterCharge({ ...sub, next_price_told_for: null }, '2027-04-15').overrideAgorot).toBe(FOUNDER);
  });
});

describe('the daily run', () => {
  const NOW = new Date('2027-03-20T08:00:00Z');
  const SUB = {
    tenant_id: 'f', billing_interval: 'month', cancel_at_period_end: false, founder_price_ask: true,
    monthly_amount_agorot: FOUNDER, joining_price_until: '2027-04-15', owner_asked_for: null, next_price_set: false,
    next_price_agorot: null, next_price_months: null, next_price_ask: false, next_price_told_for: null, next_price_resend: false,
    card_last4: '4242', updated_at: '2027-03-01T00:00:00Z',
  };

  function run(rows: Array<Record<string, unknown>>, offer: Record<string, unknown> | null = { step_agorot: 13_900, step_months: 2 }, emailed = 1) {
    const fake = makeFakeSupabase({ studio_subscriptions: rows, platform_private_offer: offer ? [offer] : [] } as Record<string, Array<Record<string, unknown>>>);
    const owner: FounderOwnerDue[] = [];
    const founders: FounderDue[] = [];
    const go = (now = NOW) => runFounderPrices(fake.client as never, {
      now: () => now,
      sendOwner: async (d) => { owner.push(d); },
      sendFounder: async (d) => { founders.push(d); return emailed; },
    });
    return { fake, owner, founders, go };
  }

  it('asks the owner 30 days ahead, once, with the soft step ready', async () => {
    const r = run([{ ...SUB }, { ...SUB, tenant_id: 'later', joining_price_until: '2027-05-15' }]);
    expect(await r.go()).toEqual({ owner: 1, founders: 0 });
    expect(r.owner).toEqual([{ tenantId: 'f', currentAgorot: FOUNDER, endsOn: '2027-04-15', tellOn: '2027-04-01', step: { agorot: 13_900, months: 2, ask: false } }]);
    expect(await r.go()).toEqual({ owner: 0, founders: 0 });
  });

  it('does not ask the owner when she already chose', async () => {
    const r = run([{ ...SUB, next_price_set: true, next_price_agorot: 9_900, next_price_months: 3 }]);
    expect((await r.go()).owner).toBe(0);
  });

  it('tells the founder 14 days ahead: the soft step when nothing was chosen', async () => {
    const r = run([{ ...SUB, owner_asked_for: '2027-04-15' }]);
    expect(await r.go(new Date('2027-04-01T08:00:00Z'))).toEqual({ owner: 0, founders: 1 });
    expect(r.founders).toEqual([{ tenantId: 'f', currentAgorot: FOUNDER, endsOn: '2027-04-15', next: { agorot: 13_900, months: 2, ask: false }, last4: '4242' }]);
    expect(r.fake.db.tables.studio_subscriptions[0]).toMatchObject({ next_price_agorot: 13_900, next_price_months: 2, next_price_set: true, next_price_told_for: '2027-04-15' });
    expect((await r.go(new Date('2027-04-02T08:00:00Z'))).founders).toBe(0);
  });

  it('tells the founder the owner\'s choice', async () => {
    const r = run([{ ...SUB, next_price_set: true, next_price_agorot: FOUNDER, next_price_months: 3, next_price_ask: true }]);
    await r.go(new Date('2027-04-01T08:00:00Z'));
    expect(r.founders[0].next).toEqual({ agorot: FOUNDER, months: 3, ask: true });
  });

  it('is not marked told when no email went, so the price can\'t rise', async () => {
    const r = run([{ ...SUB }], null, 0);
    await r.go(new Date('2027-04-01T08:00:00Z'));
    expect(r.fake.db.tables.studio_subscriptions[0].next_price_told_for).toBeNull();
  });

  it('emails again after the owner lowers a price she had already told', async () => {
    const r = run([{ ...SUB, next_price_set: true, next_price_agorot: 12_900, next_price_months: 3, next_price_told_for: '2027-04-15', next_price_resend: true }]);
    expect((await r.go(new Date('2027-04-05T08:00:00Z'))).founders).toBe(1);
    expect(r.fake.db.tables.studio_subscriptions[0].next_price_resend).toBe(false);
  });

  it('the ordinary "offer ends" email is not sent to a founder (they get this one)', async () => {
    const fake = makeFakeSupabase({ studio_subscriptions: [{ ...SUB, renewal_reminder_for: null, pending_interval: null, founder: false, free_until: null, next_charge_on: '2027-04-15' }] } as Record<string, Array<Record<string, unknown>>>);
    const sent: unknown[] = [];
    await runRenewalReminders(fake.client as never, { now: () => new Date('2027-04-01T08:00:00Z'), send: async (d) => { sent.push(d); } });
    expect(sent).toEqual([]);
  });
});

describe('the emails', () => {
  const input = { studioName: 'Lens', currentAgorot: FOUNDER, endsOn: '2027-04-15', last4: '4242', planUrl: 'https://x.test/admin/settings/payments' };

  it('the founder is told the price, when, the normal price after it and how to cancel (EN and HE)', () => {
    const en = founderNextEmail({ ...input, language: 'en', next: STEP });
    expect(en.subject).toContain('Your OpalSwift price from');
    expect(en.html).toMatch(/149/);
    expect(en.html).toContain('3 months');
    expect(en.html).toMatch(/229/);
    expect(en.html).toContain('press Cancel plan before');
    const he = founderNextEmail({ ...input, language: 'he', next: { agorot: null, months: null, ask: false } });
    expect(he.html).toContain('dir="rtl"');
    expect(he.html).toContain('למחיר הרגיל');
    expect(he.html).toContain('הגדרות ← תשלום אונליין ← המנוי שלך ב-OpalSwift ולחצו על ביטול המנוי');
  });

  it('"ask me again" tells the founder another email will come before it ends', () => {
    const en = founderNextEmail({ ...input, language: 'en', next: { agorot: FOUNDER, months: 1, ask: true } });
    expect(en.html).toContain('1 month.');
    expect(en.html).toContain('at least two weeks ahead');
  });

  it('the owner gets one tap to use the soft step, or a link to choose another', () => {
    const en = founderOwnerEmail({ language: 'en', studioName: 'Lens', currentAgorot: FOUNDER, endsOn: '2027-04-15', tellOn: '2027-04-01', step: STEP, chooseUrl: 'https://hq.test/platform/billing?founder=f' });
    expect(en.subject).toContain("Choose Lens's next OpalSwift price");
    expect(en.html).toContain('founder=f&amp;use=step');
    expect(en.html).toContain('Use this price');
    expect(en.html).toContain('Choose another');
  });
});

describe('founder-price-transparent: the step shown before paying', () => {
  it('uses the step kept with the offer, else the soft step default', () => {
    expect(founderShownStep({ step_agorot: 12_900, step_months: 2 })).toEqual({ agorot: 12_900, months: 2, ask: false });
    expect(founderShownStep(null)).toEqual({ agorot: FOUNDER_SOFT_STEP_DEFAULT.agorot, months: FOUNDER_SOFT_STEP_DEFAULT.months, ask: false });
  });
});
