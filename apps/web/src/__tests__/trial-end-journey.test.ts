/**
 * The whole way from a free trial to the 4th payment (launch check, 31 Dec 2026), through the real
 * server code: "Choose a plan" (startPlatformCardSetup), Takbull's notice that saves the card
 * (processPlatformBillingIpn), then the daily saved-card run (runPlatformBilling) month by month.
 * Fake database and the mock Takbull only. The real launch table (JOINING_PRICES) is used, so
 * this test follows the dates and prices on the website and in the terms.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { processPlatformBillingIpn, startPlatformCardSetup } from '../../../../supabase/functions/_shared/payments/takbull/platform-billing';
import { runPlatformBilling } from '../../../../supabase/functions/_shared/payments/takbull/platform-billing-charge';
import { runFounderPrices } from '../../../../supabase/functions/_shared/payments/takbull/platform-founder-price';
import { runRenewalReminders } from '../../../../supabase/functions/_shared/payments/takbull/platform-renewal-reminder';
import { MockTakbullApi } from '../../../../supabase/functions/_shared/payments/takbull/mock';
import { addDaysToDay, FOUNDING_ANNUAL_AGOROT, JOINING_PRICES, PLAN_PRICE_AGOROT, type PrivateOffer } from '@shared/platformPlan';

const TENANT = '00000000-0000-4000-8000-0000000000bb';
const LAUNCH = JOINING_PRICES[0].monthlyAgorot;

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: (k: string) => (k === 'SUPABASE_URL' ? 'https://db.example.test' : undefined) } });
});

/** A studio whose 14-day trial started on `trialStart` (Israel day), with the database's own card rules. */
function studio(trialStart: string, founder: PrivateOffer | null = null) {
  const end = new Date(`${trialStart}T10:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 14);
  const fake = makeFakeSupabase({
    platform_billing_settings: [{ id: true, charging_enabled: true }],
    tenants: [{
      id: TENANT, name: 'Harbour Yoga', contact_email: 'studio@example.test', language_default: 'en',
      trial_ends_at: end.toISOString(), signup_trial_ends_at: end.toISOString(),
      legal_profile: { legal_name: 'Harbour Yoga', business_number: '515555555' },
    }],
    studio_subscriptions: [],
    platform_payments: [],
    platform_private_offer: [],
    platform_private_claims: founder ? [{ tenant_id: TENANT, code: { step_agorot: founder.step_agorot ?? null, step_months: founder.step_months ?? null } }] : [],
  } as Record<string, Array<Record<string, unknown>>>);
  const subs = fake.db.tables.studio_subscriptions;
  // save_studio_card_token / get_studio_card_token as the migration does them (one row a studio).
  (fake.client as unknown as { rpc: unknown }).rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    if (name === 'save_studio_card_token') {
      const row = subs.find((s) => s.tenant_id === args.p_tenant_id) ?? (subs.push({ tenant_id: args.p_tenant_id, founder: false, free_until: null }), subs.at(-1)!);
      Object.assign(row, {
        card_token_enc: `enc:${args.p_token}`, next_charge_on: args.p_next_charge_on, paid_through: args.p_next_charge_on,
        billing_interval: args.p_billing_interval ?? 'month', cancel_at_period_end: false, failed_attempts: 0,
        card_last4: '4242', updated_at: '2027-01-01T00:00:00Z',
      });
      return { data: null, error: null };
    }
    if (name === 'get_studio_card_token') return { data: 'tok-1', error: null };
    if (name === 'private_offer_for_studio') return { data: founder ? [founder] : [], error: null };
    if (name === 'setup_call_credit_for') return { data: [], error: null };
    return { data: null, error: null };
  });
  return { ...fake, subs };
}

async function choosePlan(fake: ReturnType<typeof studio>, api: MockTakbullApi, interval: 'month' | 'year', now: Date) {
  const started = await startPlatformCardSetup(fake.client as never, { tenantId: TENANT, returnBaseUrl: 'https://x', now, interval }, { api });
  expect(started.ok).toBe(true);
  const row = fake.db.tables.platform_payments.at(-1)!;
  const uniqId = row.takbull_order_ref as string;
  const r = await processPlatformBillingIpn(fake.client as never, {
    uniqId, orderReference: `pb_${row.id}`, statusCode: 0, statusDescription: 'OK', action: null,
    transactionInternalNumber: api.transactionNumberFor(uniqId) as string,
  }, { api });
  expect(r.status).toBe('succeeded');
  return row;
}

/** The daily run on an Israel day; returns what was charged that day (agorot), if anything. */
async function dailyRun(fake: ReturnType<typeof studio>, api: MockTakbullApi, day: string): Promise<number | null> {
  const before = api.tokenCharges.length;
  const r = await runPlatformBilling(fake.client as never, {}, { api, now: () => new Date(`${day}T05:00:00Z`) });
  expect(r.ok).toBe(true);
  const charge = api.tokenCharges[before];
  return charge ? Math.round(charge.OrderTotalSum * 100) : null;
}

describe('trial-end journey: trial started by 31 January', () => {
  it('monthly: 3 payments at the launch price, then the normal monthly price by itself', async () => {
    const fake = studio('2027-01-20');
    const api = new MockTakbullApi();
    const first = await choosePlan(fake, api, 'month', new Date('2027-02-03T09:00:00Z'));
    expect(first).toMatchObject({ amount_agorot: LAUNCH, period_start: '2027-02-03', status: 'succeeded' });
    expect(fake.subs[0]).toMatchObject({ next_charge_on: '2027-03-03', joining_price_until: '2027-05-03', monthly_amount_agorot: LAUNCH });

    expect(await dailyRun(fake, api, '2027-03-02')).toBeNull();
    expect(await dailyRun(fake, api, '2027-03-03')).toBe(LAUNCH);
    expect(await dailyRun(fake, api, '2027-03-03')).toBeNull(); // the same day again charges nothing
    expect(await dailyRun(fake, api, '2027-04-03')).toBe(LAUNCH);
    // "We email you before it changes": 14 days before the normal price, once.
    const emails: unknown[] = [];
    for (const day of ['2027-04-18', '2027-04-19', '2027-04-20']) {
      await runRenewalReminders(fake.client as never, { now: () => new Date(`${day}T04:00:00Z`), send: async (d) => { emails.push(d); } });
    }
    expect(emails).toEqual([expect.objectContaining({ kind: 'joining_end', renewsOn: '2027-05-03', amountAgorot: PLAN_PRICE_AGOROT.month })]);
    expect(await dailyRun(fake, api, '2027-05-03')).toBe(PLAN_PRICE_AGOROT.month);
    expect(fake.subs[0]).toMatchObject({ monthly_amount_agorot: null, joining_price_until: null, next_charge_on: '2027-06-03' });
    expect(await dailyRun(fake, api, '2027-06-03')).toBe(PLAN_PRICE_AGOROT.month);

    // Every payment asked Takbull for a receipt, and each is recorded once.
    expect(api.tokenCharges.every((c) => c.CreateDocument === true)).toBe(true);
    expect(fake.db.tables.platform_payments.filter((p) => p.status === 'succeeded')).toHaveLength(5);
  });

  it('founding year: ₪1,788 once, renewing at the normal yearly price', async () => {
    const fake = studio('2027-01-31');
    const api = new MockTakbullApi();
    const first = await choosePlan(fake, api, 'year', new Date('2027-02-14T09:00:00Z'));
    expect(first).toMatchObject({ amount_agorot: FOUNDING_ANNUAL_AGOROT, billing_interval: 'year' });
    expect(fake.subs[0]).toMatchObject({ next_charge_on: '2028-02-14', joining_price_until: '2028-02-14' });
    expect(await dailyRun(fake, api, '2027-03-14')).toBeNull();
    const emails: unknown[] = [];
    await runRenewalReminders(fake.client as never, { now: () => new Date('2028-01-31T04:00:00Z'), send: async (d) => { emails.push(d); } });
    expect(emails).toEqual([expect.objectContaining({ renewsOn: '2028-02-14', amountAgorot: PLAN_PRICE_AGOROT.year })]);
    expect(await dailyRun(fake, api, '2028-02-14')).toBe(PLAN_PRICE_AGOROT.year);
    expect(fake.subs[0]).toMatchObject({ next_charge_on: '2029-02-14', monthly_amount_agorot: null });
  });
});

describe('trial-end journey: trial started from 1 February', () => {
  it('monthly: the normal monthly price from the first payment', async () => {
    const fake = studio('2027-02-01');
    const api = new MockTakbullApi();
    const first = await choosePlan(fake, api, 'month', new Date('2027-02-15T09:00:00Z'));
    expect(first).toMatchObject({ amount_agorot: PLAN_PRICE_AGOROT.month, joining_price_agorot: null });
    expect(await dailyRun(fake, api, '2027-03-15')).toBe(PLAN_PRICE_AGOROT.month);
  });

  it('yearly: the normal yearly price', async () => {
    const fake = studio('2027-02-01');
    const api = new MockTakbullApi();
    const first = await choosePlan(fake, api, 'year', new Date('2027-02-15T09:00:00Z'));
    expect(first).toMatchObject({ amount_agorot: PLAN_PRICE_AGOROT.year });
  });
});

describe('trial-end journey: a declined card', () => {
  it('tries on the day, 3 and 7 days later, tells the studio each time, and keeps the plan', async () => {
    const fake = studio('2027-01-20');
    const api = new MockTakbullApi();
    await choosePlan(fake, api, 'month', new Date('2027-02-03T09:00:00Z'));
    const told: unknown[] = [];
    const run = async (day: string) => {
      api.nextTokenAnswer = { internalCode: 1, orderStatus: 1, internalDescription: 'declined' };
      await runPlatformBilling(fake.client as never, {}, { api, now: () => new Date(`${day}T05:00:00Z`), notifyDeclined: async (e) => { told.push(e); } });
    };
    await run('2027-03-03');
    await run('2027-03-04'); // not due: no try, so the prepared decline is still waiting
    api.nextTokenAnswer = null;
    expect(api.tokenCharges).toHaveLength(1);
    await run('2027-03-06');
    await run('2027-03-10');
    await run('2027-03-20');
    expect(api.tokenCharges).toHaveLength(3);
    expect(told).toHaveLength(3);
    // Nothing is deleted: the plan, the card and every attempt are kept.
    expect(fake.subs[0]).toMatchObject({ failed_attempts: 3, next_charge_on: '2027-03-03' });
    expect(fake.db.tables.platform_payments.filter((p) => p.status === 'failed')).toHaveLength(3);
  });
});

describe('trial-end journey: a founder place', () => {
  it('the founder price for 3 months, then the step they were shown, then the normal price', async () => {
    const fake = studio('2027-01-20', { monthly_agorot: 9_900, step_agorot: 14_900, step_months: 3 });
    const api = new MockTakbullApi();
    const first = await choosePlan(fake, api, 'month', new Date('2027-02-03T09:00:00Z'));
    expect(first).toMatchObject({ amount_agorot: 9_900, private_offer: true });
    expect(fake.subs[0]).toMatchObject({ founder_price_ask: true, shown_step_agorot: 14_900, shown_step_months: 3 });

    const charged: Record<string, number> = { '2027-02-03': 9_900 };
    const told: string[] = [];
    for (let day = '2027-02-04'; day <= '2027-08-03'; day = addDaysToDay(day, 1)) {
      await runFounderPrices(fake.client as never, {
        now: () => new Date(`${day}T04:00:00Z`),
        sendOwner: async () => {},
        sendFounder: async () => { told.push(day); return 1; },
      });
      await runRenewalReminders(fake.client as never, { now: () => new Date(`${day}T04:00:00Z`), send: async (d) => { told.push(`${day} ${d.amountAgorot}`); } });
      const amount = await dailyRun(fake, api, day);
      if (amount != null) charged[day] = amount;
    }
    expect(charged).toEqual({
      '2027-02-03': 9_900, '2027-03-03': 9_900, '2027-04-03': 9_900,
      '2027-05-03': 14_900, '2027-06-03': 14_900, '2027-07-03': 14_900,
      '2027-08-03': PLAN_PRICE_AGOROT.month,
    });
    // Told 14 days before each change (the step, then the normal price), never charged a price they weren't told.
    expect(told).toEqual(['2027-04-19', `2027-07-20 ${PLAN_PRICE_AGOROT.month}`]);
  });
});
