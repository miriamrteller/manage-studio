/**
 * OpalSwift's own billing, step B2: a studio adds its card with the first month's charge on a
 * Takbull page of OpalSwift's account; the notice is checked with Takbull before the payment
 * is recorded and the card saved. Fake database and the mock Takbull only.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import {
  buildPlatformCardOrder,
  cardExpiry,
  processPlatformBillingIpn,
  startPlatformCardSetup,
  studioFirstPlanPrice,
} from '../../../../supabase/functions/_shared/payments/takbull/platform-billing';
import { MockTakbullApi } from '../../../../supabase/functions/_shared/payments/takbull/mock';
import { firstPaymentAgorot, helpPartsChargeAgorot, planPaymentAgorot } from '@shared/platformPlan';

// Amounts follow PLATFORM_PRICES_LIVE (₪1 test amounts before launch, the real prices after).
const MONTH = planPaymentAgorot('month');
const SETUP = firstPaymentAgorot('month', true) - MONTH;
const PART = helpPartsChargeAgorot(['cards']);
const TWO_PARTS = helpPartsChargeAgorot(['cards', 'offer']);

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const NOW = new Date('2026-11-10T10:00:00Z');
/** These tests are about the normal price: as from 1 February 2027, once the launch offer has ended. */
const AFTER_JOINING = { joiningPrices: [] };

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: (k: string) => (k === 'SUPABASE_URL' ? 'https://db.example.test' : undefined) } });
});

function seed(extra: Record<string, unknown[]> = {}) {
  return makeFakeSupabase({
    tenants: [{
      id: TENANT, name: 'Lens Studio', contact_email: 'studio@example.test', language_default: 'he',
      legal_profile: { legal_name: 'Lens Studio Ltd', business_number: '515555555', email: 'billing@example.test' },
    }],
    platform_payments: [],
    studio_subscriptions: [],
    ...extra,
  } as Record<string, Array<Record<string, unknown>>>);
}

describe('dates', () => {
  it('reads the card expiry as MM/YY', () => {
    expect(cardExpiry({ cardTokenExpirationMonth: 3, cardTokenExpirationYear: 2030 })).toBe('03/30');
    expect(cardExpiry({ cardTokenExpirationMonth: 13, cardTokenExpirationYear: 30 })).toBeNull();
  });
});

describe('the order', () => {
  it('is a regular card deal on OpalSwift\'s page, named pb_<id>, with a receipt', () => {
    const order = buildPlatformCardOrder({
      paymentId: 'p1', amountAgorot: 100, language: 'he',
      payer: { name: 'Lens Studio Ltd', email: 'b@x.test', businessNumber: '515555555' },
      documentType: 400, ipnUrl: 'https://ipn', successUrl: 'https://ok', cancelUrl: 'https://no',
    });
    expect(order).toMatchObject({
      order_reference: 'pb_p1', OrderTotalSum: 1, DealType: 1, CreateDocument: true, DocumentType: 400,
      IPNAddress: 'https://ipn', RedirectAddress: 'https://ok', CancelReturnAddress: 'https://no', Currency: 'ILS',
      Customer: { CustomerFullName: 'Lens Studio Ltd', Email: 'b@x.test', IdentityNumber: '515555555' },
    });
  });
});

describe('a price that can\'t be read', () => {
  it.each(['studio_subscriptions', 'platform_payments', 'tenants'])('%s down: no price, never another one', async (table) => {
    const { client } = seed();
    const from = client.from;
    const down: Record<string, unknown> = {};
    for (const k of ['select', 'eq', 'limit']) down[k] = () => down;
    down.maybeSingle = async () => ({ data: null, error: new Error('down') });
    down.then = (r: (v: unknown) => unknown) => r({ data: null, error: new Error('down') });
    const broken = { ...client, from: (t: string) => (t === table ? down : from(t)) };
    await expect(studioFirstPlanPrice(broken as never, { tenantId: TENANT, today: '2027-01-10', trialEndsAt: null })).rejects.toThrow('down');
  });
});

describe('choosing a plan', () => {
  it('yearly: one payment for the year, no set-up unless ticked', async () => {
    const { db, client } = seed();
    const api = new MockTakbullApi();
    const r = await startPlatformCardSetup(client as never, { tenantId: TENANT, returnBaseUrl: 'https://lens.example.test/', now: NOW, interval: 'year' }, { ...AFTER_JOINING, api });
    expect(r.ok).toBe(true);
    const row = db.tables.platform_payments[0];
    expect(row).toMatchObject({ billing_interval: 'year', period_start: '2026-11-10', period_month: '2026-11-01', setup_agorot: 0 });
    const order = api.orders.get(row.takbull_order_ref as string);
    expect(order?.Products).toHaveLength(1);
  });

  it('monthly with set-up: the set-up fee is its own line on the receipt', async () => {
    const { db, client } = seed();
    const api = new MockTakbullApi();
    const r = await startPlatformCardSetup(client as never, { tenantId: TENANT, returnBaseUrl: 'https://lens.example.test/', now: NOW, interval: 'month', withSetup: true }, { ...AFTER_JOINING, api });
    expect(r.ok).toBe(true);
    const row = db.tables.platform_payments[0];
    expect(Number(row.setup_agorot)).toBeGreaterThan(0);
    expect(Number(row.amount_agorot)).toBe(MONTH + Number(row.setup_agorot));
    const order = api.orders.get(row.takbull_order_ref as string);
    expect(order?.Products).toHaveLength(2);
  });

  it('help with one part: each part is its own receipt line, recorded apart from set-up', async () => {
    const { db, client } = seed();
    const api = new MockTakbullApi();
    const r = await startPlatformCardSetup(client as never, {
      tenantId: TENANT, returnBaseUrl: 'https://lens.example.test/', now: NOW, interval: 'month', helpParts: ['offer', 'cards'],
    }, { ...AFTER_JOINING, api });
    expect(r.ok).toBe(true);
    const row = db.tables.platform_payments[0];
    expect(row).toMatchObject({ setup_agorot: 0, help_parts: ['cards', 'offer'], help_agorot: TWO_PARTS, amount_agorot: MONTH + TWO_PARTS });
    const order = api.orders.get(row.takbull_order_ref as string);
    expect(order?.Products?.map((p) => [p.ProductName, p.Price])).toEqual([
      ['מנוי OpalSwift חודשי', MONTH / 100],
      ['עזרה בחלק אחד: קבלת תשלומים בכרטיס אשראי (30 דקות)', PART / 100],
      ['עזרה בחלק אחד: מה שאתם מציעים והמחירים (30 דקות)', (TWO_PARTS - PART) / 100],
    ]);
  });

  it('full set-up covers every part, so parts are not charged with it', async () => {
    const { db, client } = seed();
    const api = new MockTakbullApi();
    await startPlatformCardSetup(client as never, {
      tenantId: TENANT, returnBaseUrl: 'https://x', now: NOW, interval: 'month', withSetup: true, helpParts: ['cards'],
    }, { ...AFTER_JOINING, api });
    expect(db.tables.platform_payments[0]).toMatchObject({ setup_agorot: SETUP, help_parts: [], help_agorot: 0, amount_agorot: MONTH + SETUP });
  });

  it('starts the paid period when the free trial ends, not before', async () => {
    const { db, client } = seed({
      tenants: [{ id: TENANT, name: 'Lens Studio', contact_email: 'studio@example.test', language_default: 'en', trial_ends_at: '2026-11-20T12:00:00Z', legal_profile: {} }],
    });
    const api = new MockTakbullApi();
    await startPlatformCardSetup(client as never, { tenantId: TENANT, returnBaseUrl: 'https://lens.example.test/', now: NOW, interval: 'month' }, { ...AFTER_JOINING, api });
    expect(db.tables.platform_payments[0]).toMatchObject({ period_start: '2026-11-20', period_month: '2026-11-01' });
  });
});

describe('adding a card', () => {
  it('records a pending charge for this month\'s plan price and opens Takbull\'s page', async () => {
    const { db, client } = seed();
    const api = new MockTakbullApi();
    const r = await startPlatformCardSetup(client as never, { tenantId: TENANT, returnBaseUrl: 'https://lens.example.test/', now: NOW }, { ...AFTER_JOINING, api });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.amountAgorot).toBe(MONTH);
    expect(r.url).toContain('PaymentGateway?orderUniqId=');
    const row = db.tables.platform_payments[0];
    expect(row).toMatchObject({ tenant_id: TENANT, period_month: '2026-11-01', attempt: 1, amount_agorot: MONTH, status: 'pending' });
    expect(row.takbull_order_ref).toBeTruthy();
    const order = api.orders.get(row.takbull_order_ref as string);
    expect(order?.order_reference).toBe(`pb_${row.id}`);
    expect(order?.IPNAddress).toBe('https://db.example.test/functions/v1/platform-billing-ipn');
    expect(order?.RedirectAddress).toBe('https://lens.example.test/admin/setup/payments?plan_card=done');
    expect(order?.Customer?.IdentityNumber).toBe('515555555');
  });

  it('charges the studio\'s monthly price when one is set, as the next attempt', async () => {
    const { db, client } = seed({
      studio_subscriptions: [{ tenant_id: TENANT, monthly_amount_agorot: 9900 }],
      platform_payments: [{ id: 'old', tenant_id: TENANT, period_month: '2026-11-01', attempt: 1, amount_agorot: 9900, status: 'failed' }],
    });
    const r = await startPlatformCardSetup(client as never, { tenantId: TENANT, returnBaseUrl: 'https://x', now: NOW }, { ...AFTER_JOINING, api: new MockTakbullApi() });
    expect(r.ok && r.amountAgorot).toBe(9900);
    expect(db.tables.platform_payments.find((p) => p.id !== 'old')).toMatchObject({ attempt: 2, amount_agorot: 9900 });
  });

  it('does not charge a month that is already paid', async () => {
    const { client } = seed({
      platform_payments: [{ id: 'paid', tenant_id: TENANT, period_month: '2026-11-01', attempt: 1, amount_agorot: 100, status: 'succeeded' }],
    });
    const r = await startPlatformCardSetup(client as never, { tenantId: TENANT, returnBaseUrl: 'https://x', now: NOW }, { ...AFTER_JOINING, api: new MockTakbullApi() });
    expect(r).toEqual({ ok: false, code: 'already_paid' });
  });

  it('marks the attempt failed when Takbull refuses the page', async () => {
    const { db, client } = seed();
    const r = await startPlatformCardSetup(client as never, { tenantId: TENANT, returnBaseUrl: 'https://x', now: NOW }, { ...AFTER_JOINING, api: new MockTakbullApi('invalid-key') });
    expect(r.ok).toBe(false);
    expect(db.tables.platform_payments[0].status).toBe('failed');
  });
});

describe('the payment notice', () => {
  async function started() {
    const fake = seed();
    const api = new MockTakbullApi();
    await startPlatformCardSetup(fake.client as never, { tenantId: TENANT, returnBaseUrl: 'https://x', now: NOW }, { ...AFTER_JOINING, api });
    const row = fake.db.tables.platform_payments[0];
    const uniqId = row.takbull_order_ref as string;
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    (fake.client as unknown as { rpc: typeof rpc }).rpc = rpc;
    const ipn = {
      uniqId, orderReference: `pb_${row.id}`, statusCode: 0, statusDescription: 'OK', action: null,
      transactionInternalNumber: api.transactionNumberFor(uniqId) as string,
    };
    return { ...fake, api, row, ipn, rpc };
  }

  it('records the payment and saves the card, after Takbull confirms it', async () => {
    const { client, api, row, ipn, rpc } = await started();
    const r = await processPlatformBillingIpn(client as never, ipn, { api });
    expect(r).toEqual({ status: 'succeeded', paymentId: row.id, duplicate: false });
    expect(row.status).toBe('succeeded');
    expect(row.takbull_transaction_id).toBe(ipn.transactionInternalNumber);
    expect(rpc).toHaveBeenCalledWith('save_studio_card_token', expect.objectContaining({
      p_tenant_id: TENANT, p_last4: '4242', p_expiry: '12/30', p_next_charge_on: '2026-12-10', p_billing_interval: 'month', p_setup_included: false,
    }));
    // A second notice changes nothing.
    const again = await processPlatformBillingIpn(client as never, ipn, { api });
    expect(again).toMatchObject({ status: 'succeeded', duplicate: true });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('help parts paid with the plan are added to the studio and passed on', async () => {
    const fake = seed();
    const api = new MockTakbullApi();
    await startPlatformCardSetup(fake.client as never, { tenantId: TENANT, returnBaseUrl: 'https://x', now: NOW, helpParts: ['data'] }, { ...AFTER_JOINING, api });
    const row = fake.db.tables.platform_payments[0];
    const uniqId = row.takbull_order_ref as string;
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    (fake.client as unknown as { rpc: typeof rpc }).rpc = rpc;
    const onPaid = vi.fn(async () => {});
    await processPlatformBillingIpn(fake.client as never, {
      uniqId, orderReference: `pb_${row.id}`, statusCode: 0, statusDescription: 'OK', action: null,
      transactionInternalNumber: api.transactionNumberFor(uniqId) as string,
    }, { api, onPaid });
    expect(rpc).toHaveBeenCalledWith('add_studio_help_parts', { p_tenant_id: TENANT, p_parts: ['data'] });
    expect(onPaid).toHaveBeenCalledWith(expect.objectContaining({ tenantId: TENANT, setupAgorot: 0, helpParts: ['data'] }));
  });

  it('saves nothing when Takbull does not know the order', async () => {
    const { client, row, ipn, rpc } = await started();
    const r = await processPlatformBillingIpn(client as never, ipn, { api: new MockTakbullApi() });
    expect(r.status).toBe('unverified');
    expect(row.status).toBe('pending');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('saves nothing when the amount is not ours', async () => {
    const { client, api, row, ipn, rpc } = await started();
    api.transactions.get(ipn.transactionInternalNumber)!.amount = 50;
    const r = await processPlatformBillingIpn(client as never, ipn, { api });
    expect(r.status).toBe('amount_mismatch');
    expect(row.status).toBe('pending');
    expect(rpc).not.toHaveBeenCalled();
  });

  // Bug (26 Dec 2026, takbull-declined-try-then-paid): on live the first try on the "Pay" page was
  // declined (status 4) and the second went through; the second must always count.
  it('takbull-declined-try-then-paid: a declined try on the Pay page leaves it open, and the next try pays it', async () => {
    const { client, api, row, ipn } = await started();
    const tx = api.transactions.get(ipn.transactionInternalNumber)!;
    tx.status = 2;
    const declined = await processPlatformBillingIpn(client as never, ipn, { api });
    expect(declined.status).toBe('declined_try');
    expect(row.status).toBe('pending');
    tx.status = 1;
    const paid = await processPlatformBillingIpn(client as never, ipn, { api });
    expect(paid.status).toBe('succeeded');
    expect(row.status).toBe('succeeded');
  });

  it('takbull-declined-try-then-paid: a Pay page payment already marked failed is still paid by a confirmed try', async () => {
    const { client, api, row, ipn } = await started();
    row.status = 'failed';
    const paid = await processPlatformBillingIpn(client as never, ipn, { api });
    expect(paid.status).toBe('succeeded');
    expect(row.status).toBe('succeeded');
  });

  it('ignores a notice for an order that is not OpalSwift\'s', async () => {
    const { client, api, ipn } = await started();
    const r = await processPlatformBillingIpn(client as never, { ...ipn, orderReference: 'some-studio-payment', uniqId: 'other' }, { api });
    expect(r).toEqual({ status: 'unknown_order' });
  });
});

describe('the joining price (owner, 26 Dec 2026)', () => {
  const STEPS = [{ lastDay: '2026-11-30', monthlyAgorot: 9_900 }, { lastDay: '2026-12-31', monthlyAgorot: 14_900 }];
  const TRIAL_FROM_5_NOV = { trial_ends_at: '2026-11-19T10:00:00.000Z' };

  function seedTrial(extra: Record<string, unknown[]> = {}) {
    const fake = seed(extra);
    Object.assign(fake.db.tables.tenants[0], TRIAL_FROM_5_NOV);
    return fake;
  }

  async function pay(fake: ReturnType<typeof seed>, input: Record<string, unknown> = {}) {
    const api = new MockTakbullApi();
    await startPlatformCardSetup(fake.client as never, { tenantId: TENANT, returnBaseUrl: 'https://x', now: NOW, ...input }, { api, joiningPrices: STEPS });
    const row = fake.db.tables.platform_payments.at(-1)!;
    const uniqId = row.takbull_order_ref as string;
    (fake.client as unknown as { rpc: unknown }).rpc = vi.fn(async () => ({ data: null, error: null }));
    await processPlatformBillingIpn(fake.client as never, {
      uniqId, orderReference: `pb_${row.id}`, statusCode: 0, statusDescription: 'OK', action: null,
      transactionInternalNumber: api.transactionNumberFor(uniqId) as string,
    }, { api });
    return row;
  }

  it('the first monthly payment is the joining price of the day the trial started', async () => {
    const fake = seedTrial({ studio_subscriptions: [{ tenant_id: TENANT, monthly_amount_agorot: null, joining_price_until: null }] });
    const row = await pay(fake, { interval: 'month' });
    expect(row).toMatchObject({ billing_interval: 'month', amount_agorot: 9_900, joining_price_agorot: 9_900, period_start: '2026-11-19' });
  });

  it('founding annual: a yearly first payment is ₪1,788 while the launch offer runs', async () => {
    const fake = seedTrial({ studio_subscriptions: [{ tenant_id: TENANT, monthly_amount_agorot: null, joining_price_until: null }] });
    const row = await pay(fake, { interval: 'year' });
    expect(row).toMatchObject({ billing_interval: 'year', amount_agorot: 178_800, joining_price_agorot: 178_800, period_start: '2026-11-19' });
    expect(fake.db.tables.studio_subscriptions[0]).toMatchObject({ monthly_amount_agorot: 178_800, joining_price_until: '2027-11-19' });
  });

  it('once paid, the monthly plan keeps it for 3 months from its first day', async () => {
    const fake = seedTrial({ studio_subscriptions: [{ tenant_id: TENANT, monthly_amount_agorot: null, joining_price_until: null }] });
    await pay(fake);
    expect(fake.db.tables.studio_subscriptions[0]).toMatchObject({ monthly_amount_agorot: 9_900, joining_price_until: '2027-02-19' });
  });

  it('a studio that comes back after a paid plan gets the price of the day it comes back', async () => {
    const fake = seedTrial({
      studio_subscriptions: [{ tenant_id: TENANT, monthly_amount_agorot: 9_900, joining_price_until: '2027-06-01' }],
      platform_payments: [{ id: 'old', tenant_id: TENANT, period_month: '2026-06-01', attempt: 1, status: 'succeeded', live_price: true, amount_agorot: 9_900 }],
    });
    const later = new Date('2026-12-05T10:00:00Z');
    const row = await pay(fake, { now: later });
    expect(row).toMatchObject({ amount_agorot: 14_900, joining_price_agorot: 14_900 });
    expect(fake.db.tables.studio_subscriptions[0]).toMatchObject({ monthly_amount_agorot: 14_900, joining_price_until: '2027-03-05' });
  });

  it('after the last joining price, a returning studio pays the normal price and its old joining price is cleared', async () => {
    const fake = seedTrial({
      studio_subscriptions: [{ tenant_id: TENANT, monthly_amount_agorot: 9_900, joining_price_until: '2027-06-01' }],
      platform_payments: [{ id: 'old', tenant_id: TENANT, period_month: '2026-06-01', attempt: 1, status: 'succeeded', live_price: true, amount_agorot: 9_900 }],
    });
    const row = await pay(fake, { now: new Date('2027-01-05T10:00:00Z') });
    expect(row).toMatchObject({ amount_agorot: planPaymentAgorot('month'), joining_price_agorot: null });
    expect(fake.db.tables.studio_subscriptions[0]).toMatchObject({ monthly_amount_agorot: null, joining_price_until: null });
  });

  it('a price the platform owner set for one studio wins over the joining price', async () => {
    const fake = seedTrial({ studio_subscriptions: [{ tenant_id: TENANT, monthly_amount_agorot: 5_000, joining_price_until: null }] });
    const row = await pay(fake);
    expect(row).toMatchObject({ amount_agorot: 5_000, joining_price_agorot: null });
    expect(fake.db.tables.studio_subscriptions[0]).toMatchObject({ monthly_amount_agorot: 5_000 });
  });
});
