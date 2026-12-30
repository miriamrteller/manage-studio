/**
 * Takbull PR 3: monthly fees charged to the saved card (ChargeToken).
 *
 * ChargeToken's own answer decides, with no wait for a notice. Only internalCode 0 with
 * orderStatus 3 ("Completed" in the docs' order table) is paid; a refusal fails the attempt
 * (the monthly run then applies dunning); anything else, or no answer, stays pending, is never
 * marked paid and is never charged again. A notice that arrives later is checked with Takbull
 * (GetOrder must name our payment) before it settles.
 *
 * Every Takbull answer here is MOCKED (MockTakbullApi or vi.fn), not a sandbox result. The paid
 * mapping still has to be confirmed with a sandbox charge before launch.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';

vi.mock('../../../../supabase/functions/_shared/payments/bundled-document-pdf.ts', () => ({
  fetchAndStoreBundledDocumentPdf: vi.fn(async () => ({ pdfPath: null })),
}));
vi.mock('../../../../supabase/functions/_shared/payments/send-payment-document-admin-email.ts', () => ({
  sendPaymentDocumentAdminEmail: vi.fn(async () => ({ sent: true })),
}));
vi.mock('../../../../supabase/functions/_shared/payments/finalise-payment.ts', () => ({
  finalisePayment: vi.fn(async () => undefined),
}));
const dunning = vi.hoisted(() => vi.fn(async () => ({ attemptCount: 1, nextAttemptAt: null, suspended: false })));
vi.mock('../../../../supabase/functions/_shared/payments/apply-billing-schedule-dunning-failure.ts', () => ({
  applyBillingScheduleDunningFailure: dunning,
}));
const providerForTenant = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../../../../supabase/functions/_shared/payments/index.ts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, getPaymentProviderForTenant: vi.fn(async () => providerForTenant.current) };
});

import {
  buildTakbullTokenCharge,
  takbullChargePeriod,
  takbullRenewalKey,
  takbullTokenOrderRef,
  takbullTokenOutcome,
  TakbullPaymentProvider,
} from '../../../../supabase/functions/_shared/payments/providers/takbull';
import { processTakbullIpn, takbullOrderIsOurs } from '../../../../supabase/functions/_shared/payments/takbull/process-ipn';
import { parseTakbullIpn } from '../../../../supabase/functions/_shared/payments/takbull/ipn';
import { TakbullDuplicateChargeError } from '../../../../supabase/functions/_shared/payments/takbull/pending-charge';
import { MockTakbullApi } from '../../../../supabase/functions/_shared/payments/takbull/mock';
import { TakbullApiError } from '../../../../supabase/functions/_shared/payments/takbull/client';
import { processBillingSchedule, providerUsesSavedTokenRenewal } from '../../../../supabase/functions/_shared/payments/renewal-billing';
import { cardLinkRef } from '../../../../supabase/functions/_shared/payments/card-link';
import {
  CARD_LINK_PAYMENT_PROVIDERS,
  cardLinkShown,
  cardLinkSupported,
  monthlyFeesShown,
  monthlyFeesSupported,
  TAKBULL_MONTHLY_FEES_CONFIRMED,
} from '@shared/providerPairing';

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const ENGAGEMENT = '00000000-0000-4000-8000-0000000000e1';
const BILLING = '00000000-0000-4000-8000-0000000000b1';
const PERSON = '00000000-0000-4000-8000-0000000000c1';
const SCHEDULE = '00000000-0000-4000-8000-0000000000d1';
const OFFERING = '00000000-0000-4000-8000-0000000000f9';
const PAYMENT = '00000000-0000-4000-8000-0000000000f1';

const renewalMetadata = {
  tenant_id: TENANT, engagement_id: ENGAGEMENT, billing_account_id: BILLING, charge_type: 'renewal' as const,
  billing_schedule_id: SCHEDULE, person_id: PERSON, total_amount_minor: '30000',
};
const RENEWAL_KEY = `renewal-${ENGAGEMENT}-2026-12`;

function seed(extra: Record<string, Array<Record<string, unknown>>> = {}) {
  return makeFakeSupabase({
    tenants: [{ id: TENANT, language_default: 'he', takbull_document_type: 320, currency: 'ILS', payment_provider: 'takbull' }],
    engagements: [{ id: ENGAGEMENT, person_id: PERSON, offering_id: OFFERING, billing_account_id: BILLING, provider_customer_ref: null }],
    people: [{ id: PERSON, account_id: null, name: 'Parent', email: 'parent@x.test', emergency_contact_phone: null }],
    billing_accounts: [{ id: BILLING, person_id: PERSON, account_id: null, business_tax_id: null }],
    payments: [], takbull_orders: [], audit_log: [], payment_method_tokens: [], document_queue: [],
    ...extra,
  });
}

function provider(client: unknown, api: MockTakbullApi, finalise = vi.fn(async () => undefined)) {
  return { provider: new TakbullPaymentProvider(client as never, async () => api, finalise as never), finalise };
}

function charge(p: TakbullPaymentProvider, key = takbullRenewalKey(RENEWAL_KEY, 0)) {
  return p.chargeWithToken({ lineItem: { name: 'Ballet' }, amountMinor: 30000, currency: 'ILS', idempotencyKey: key, metadata: renewalMetadata, savedToken: 'tok-saved' });
}

beforeEach(() => {
  vi.stubEnv('SUPABASE_URL', 'https://proj.supabase.co');
  vi.stubEnv('APP_URL', 'https://studio.test');
  dunning.mockClear();
});

describe('what ChargeToken\'s answer means (fail closed)', () => {
  it('is paid only with internalCode 0 and orderStatus 3', () => {
    expect(takbullTokenOutcome({ internalCode: 0, orderStatus: 3 })).toBe('paid');
  });
  it('is a decline when Takbull refuses the charge', () => {
    expect(takbullTokenOutcome({ internalCode: 4, orderStatus: 3 })).toBe('declined');
  });
  it('is never paid for any other status, or none', () => {
    for (const orderStatus of [0, 1, 2, 4, 5, 6, 7, 8, 9, undefined]) {
      expect(takbullTokenOutcome({ internalCode: 0, orderStatus })).toBe('unclear');
    }
  });
  it('keeps Takbull\'s order number apart from a transaction number (refunds need the latter)', () => {
    expect(takbullTokenOrderRef(7001, 'fallback')).toBe('takbull_order_7001');
    expect(takbullTokenOrderRef(0, 'fallback')).toBe('fallback');
    expect(takbullTokenOrderRef(undefined, 'fallback')).toBe('fallback');
  });
});

describe('keys and the request', () => {
  it('names the month a charge pays, one key per attempt', () => {
    expect(takbullRenewalKey(RENEWAL_KEY, 2)).toBe(`${RENEWAL_KEY}-a2`);
    expect(takbullChargePeriod(`${RENEWAL_KEY}-a0`)).toBe('2026-12');
    expect(takbullChargePeriod(cardLinkRef(SCHEDULE, '2027-01'))).toBe('2027-01');
    expect(takbullChargePeriod('k')).toBeNull();
  });

  it('charges the saved card as one regular payment, with our payment id and the document', () => {
    const request = buildTakbullTokenCharge({
      paymentId: PAYMENT, amountMinor: 30000, currency: 'ILS', language: 'he', documentType: 320,
      payer: { name: 'Parent', email: null, phone: null, identityNumber: null },
      lineName: 'Ballet', ipnUrl: 'https://fn/takbull-ipn', successUrl: 's', cancelUrl: 'c', cardToken: 'tok',
    });
    expect(request).toMatchObject({
      order_reference: PAYMENT, OrderTotalSum: 300, DealType: 1, CreateDocument: true, DocumentType: 320,
      IPNAddress: 'https://fn/takbull-ipn', CreditCard: { CardExternalToken: 'tok' },
    });
    for (const pageOnly of ['DisplayType', 'PostProcessMethod', 'IsMobile', 'PaymentMethodType', 'MaxNumberOfPayments']) {
      expect(request).not.toHaveProperty(pageOnly);
    }
  });
});

describe('chargeWithToken', () => {
  it('settles a completed charge at once and moves the plan past exactly that month', async () => {
    const { db, client } = seed();
    const api = new MockTakbullApi();
    const { provider: p, finalise } = provider(client, api);
    const result = await charge(p);

    expect(api.tokenCharges).toHaveLength(1);
    expect(api.tokenCharges[0].CreditCard.CardExternalToken).toBe('tok-saved');
    expect(db.tables.payments[0]).toMatchObject({ status: 'succeeded', provider_payment_ref: 'takbull_order_700001', payment_method: 'card' });
    expect(result.providerPaymentRef).toBe('takbull_order_700001');
    expect(finalise).toHaveBeenCalledWith(client, expect.objectContaining({
      chargeType: 'renewal', billingScheduleId: SCHEDULE, paidForPeriod: '2026-12', skipDocumentEnqueue: true,
    }));
  });

  it('fails a refused charge and throws, so the monthly run counts a failed attempt', async () => {
    const { db, client } = seed();
    const api = new MockTakbullApi();
    api.nextTokenAnswer = new TakbullApiError('Card declined', { endpoint: 'ChargeToken', code: 4, retryable: true });
    const { provider: p, finalise } = provider(client, api);
    await expect(charge(p)).rejects.toThrow('Card declined');
    expect(db.tables.payments[0].status).toBe('failed');
    expect(db.tables.takbull_orders[0].charge_key).toBeNull();
    expect(finalise).not.toHaveBeenCalled();
  });

  it('keeps a charge with no answer pending and never sends that attempt again', async () => {
    const { db, client } = seed();
    const api = new MockTakbullApi();
    api.nextTokenAnswer = new TakbullApiError('timed out', { endpoint: 'ChargeToken', retryable: true });
    const { provider: p, finalise } = provider(client, api);
    const result = await charge(p);
    expect(result.pendingWebhook).toBe(true);
    expect(db.tables.payments[0].status).toBe('pending');
    expect(db.tables.audit_log).toContainEqual(expect.objectContaining({ action: 'payment.charge_unclear' }));

    await expect(charge(p)).rejects.toBeInstanceOf(TakbullDuplicateChargeError);
    expect(api.tokenCharges).toHaveLength(1);
    expect(finalise).not.toHaveBeenCalled();
  });

  it('never marks a status other than "Completed" as paid', async () => {
    for (const orderStatus of [0, 1, 2, 9]) {
      const { db, client } = seed();
      const api = new MockTakbullApi();
      api.nextTokenAnswer = { orderStatus, orderId: 55 };
      const { provider: p, finalise } = provider(client, api);
      const result = await charge(p);
      expect(result.pendingWebhook).toBe(true);
      expect(db.tables.payments[0]).toMatchObject({ status: 'pending', provider_payment_ref: 'takbull_order_55' });
      expect(finalise).not.toHaveBeenCalled();
    }
  });

  it('a paid attempt is never charged again', async () => {
    const { client } = seed();
    const api = new MockTakbullApi();
    const { provider: p } = provider(client, api);
    await charge(p);
    await expect(charge(p)).rejects.toBeInstanceOf(TakbullDuplicateChargeError);
    expect(api.tokenCharges).toHaveLength(1);
  });

  it('a failed attempt frees its key, so the next try is a new charge', async () => {
    const { db, client } = seed();
    const api = new MockTakbullApi();
    api.nextTokenAnswer = new TakbullApiError('Card declined', { endpoint: 'ChargeToken', code: 4, retryable: true });
    const { provider: p } = provider(client, api);
    await expect(charge(p)).rejects.toThrow();
    await charge(p);
    expect(api.tokenCharges).toHaveLength(2);
    expect(db.tables.payments.map((r) => r.status)).toEqual(['failed', 'succeeded']);
  });
});

describe('the monthly run', () => {
  function seedRun(attempt = 0) {
    return seed({
      offerings: [{ id: OFFERING, price_minor: 30000, currency: 'ILS', billing_mode: 'recurring' }],
      billing_schedules: [{ id: SCHEDULE, tenant_id: TENANT, engagement_id: ENGAGEMENT, billing_account_id: BILLING, attempt_count: attempt, next_billing_date: '2026-12-01' }],
      payment_method_tokens: [
        { id: 'tok-row-1', billing_account_id: BILLING, provider: 'takbull', provider_token: 'tok-saved', revoked_at: null, is_default: true },
      ],
    });
  }
  const schedule = (attempt = 0) => ({ id: SCHEDULE, tenant_id: TENANT, engagement_id: ENGAGEMENT, billing_account_id: BILLING, attempt_count: attempt }) as never;

  it('charges Takbull studios\' saved cards, one key per attempt', async () => {
    expect(providerUsesSavedTokenRenewal('takbull')).toBe(true);
    const { client } = seedRun(1);
    const chargeWithToken = vi.fn(async () => ({ providerPaymentRef: 'x' }));
    providerForTenant.current = { slug: 'takbull', chargeWithToken, createCharge: vi.fn() };
    expect(await processBillingSchedule(client as never, schedule(1), '2026-12')).toEqual({ outcome: 'charged' });
    expect(chargeWithToken).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: `${RENEWAL_KEY}-a1`, savedToken: 'tok-saved' }));
    expect(dunning).not.toHaveBeenCalled();
  });

  it('skips an attempt already sent, with no dunning', async () => {
    const { client } = seedRun();
    providerForTenant.current = { slug: 'takbull', chargeWithToken: vi.fn(async () => { throw new TakbullDuplicateChargeError(); }), createCharge: vi.fn() };
    expect(await processBillingSchedule(client as never, schedule(), '2026-12')).toEqual({ outcome: 'skipped' });
    expect(dunning).not.toHaveBeenCalled();
  });

  it('applies dunning to a decline', async () => {
    const { client } = seedRun();
    providerForTenant.current = { slug: 'takbull', chargeWithToken: vi.fn(async () => { throw new Error('Card declined'); }), createCharge: vi.fn() };
    expect(await processBillingSchedule(client as never, schedule(), '2026-12')).toMatchObject({ outcome: 'failed' });
    expect(dunning).toHaveBeenCalledWith(client, expect.objectContaining({ billingScheduleId: SCHEDULE }));
  });
});

describe('a notice for a saved-card charge that stayed pending', () => {
  const UNIQ = 'uniq-token-1';
  const TX = '000009001';
  function seedPending() {
    return seed({
      payments: [{
        id: PAYMENT, tenant_id: TENANT, provider: 'takbull', provider_payment_ref: 'takbull_order_55', status: 'pending',
        engagement_id: ENGAGEMENT, billing_account_id: BILLING, charge_type: 'renewal', total_amount_minor: 30000,
        pretax_amount_minor: 0, vat_amount_minor: 0, vat_rate: 0, currency: 'ILS', person_id: PERSON, offering_id: OFFERING,
        job_payment_request_id: null,
      }],
      takbull_orders: [{ payment_id: PAYMENT, tenant_id: TENANT, uniq_id: null, metadata: renewalMetadata, save_card: false, charge_key: `${RENEWAL_KEY}-a0`, paid_for_period: '2026-12' }],
    });
  }
  function api(orderReference: string, txStatus = 1) {
    const a = new MockTakbullApi();
    a.getOrder = vi.fn(async () => ({ uniqId: UNIQ, order_reference: orderReference, orderStatus: 3 }));
    a.validateNotification = vi.fn(async () => ({ internalCode: 0, orderStatus: 3 }));
    a.getTransaction = vi.fn(async () => ({ amount: 300, statusCode: 0, status: txStatus, transactionType: 10, paymentMethod: 3 }));
    return a;
  }
  const notice = parseTakbullIpn(`https://fn/takbull-ipn?uniqId=${UNIQ}&order_reference=${PAYMENT}&transactionInternalNumber=${TX}`);

  it('is ours only when Takbull\'s GetOrder names our payment', () => {
    expect(takbullOrderIsOurs({ uniqId: UNIQ, order_reference: PAYMENT }, UNIQ, PAYMENT)).toBe(true);
    expect(takbullOrderIsOurs({ uniqId: UNIQ, order_reference: 'other' }, UNIQ, PAYMENT)).toBe(false);
    expect(takbullOrderIsOurs({ uniqId: 'x', order_reference: PAYMENT }, UNIQ, PAYMENT)).toBe(false);
  });

  it('is refused when the order belongs to another payment', async () => {
    const { db, client } = seedPending();
    const finalise = vi.fn(async () => undefined);
    const result = await processTakbullIpn(client as never, notice, { apiFor: async () => api('someone-else'), finalise });
    expect(result).toMatchObject({ status: 'unverified' });
    expect(db.tables.payments[0].status).toBe('pending');
    expect(finalise).not.toHaveBeenCalled();
  });

  it('settles once, checked with Takbull, for exactly that month', async () => {
    const { db, client } = seedPending();
    const finalise = vi.fn(async () => undefined);
    const result = await processTakbullIpn(client as never, notice, { apiFor: async () => api(PAYMENT), finalise });
    expect(result).toEqual({ status: 'succeeded', paymentId: PAYMENT, duplicate: false });
    expect(db.tables.takbull_orders[0].uniq_id).toBe(UNIQ);
    expect(db.tables.payments[0]).toMatchObject({ status: 'succeeded', provider_payment_ref: TX });
    expect(finalise).toHaveBeenCalledWith(client, expect.objectContaining({ paidForPeriod: '2026-12', billingScheduleId: SCHEDULE }));

    const again = await processTakbullIpn(client as never, notice, { apiFor: async () => api(PAYMENT), finalise });
    expect(again).toMatchObject({ duplicate: true });
    expect(finalise).toHaveBeenCalledTimes(1);
  });

  it('what fails after a paid notice is tried again at once, then finished by Takbull\'s next notice, once', async () => {
    const { db, client } = seedPending();
    const deps = (finalise: unknown) => ({ apiFor: async () => api(PAYMENT), finalise: finalise as never });
    const down = vi.fn(async () => { throw new Error('Could not save the plan'); });
    await expect(processTakbullIpn(client as never, notice, deps(down))).rejects.toThrow('Could not save the plan');
    expect(down).toHaveBeenCalledTimes(2);
    expect(db.tables.payments[0].status).toBe('succeeded');

    const finalise = vi.fn(async () => undefined);
    expect(await processTakbullIpn(client as never, notice, deps(finalise))).toMatchObject({ status: 'succeeded', duplicate: true });
    expect(finalise).toHaveBeenCalledWith(client, expect.objectContaining({ paidForPeriod: '2026-12', billingScheduleId: SCHEDULE }));
    await processTakbullIpn(client as never, notice, deps(finalise));
    expect(finalise).toHaveBeenCalledTimes(1);
  });

  it('a decline counts one failed attempt, once', async () => {
    const { db, client } = seedPending();
    const result = await processTakbullIpn(client as never, notice, { apiFor: async () => api(PAYMENT, 2) });
    expect(result).toMatchObject({ status: 'failed', duplicate: false });
    expect(db.tables.payments[0].status).toBe('failed');
    expect(dunning).toHaveBeenCalledTimes(1);
    await processTakbullIpn(client as never, notice, { apiFor: async () => api(PAYMENT, 2) });
    expect(dunning).toHaveBeenCalledTimes(1);
  });
});

describe('card link and monthly classes', () => {
  it('Takbull studios can run monthly classes and send a card link', () => {
    expect(monthlyFeesSupported('takbull')).toBe(true);
    expect(cardLinkSupported('takbull')).toBe(true);
    expect(CARD_LINK_PAYMENT_PROVIDERS).toContain('takbull');
  });

  it('until a sandbox charge confirms the paid answer, shows them on the dev site only', () => {
    expect(TAKBULL_MONTHLY_FEES_CONFIRMED).toBe(false);
    expect(monthlyFeesShown('takbull', false)).toBe(false);
    expect(cardLinkShown('takbull', false)).toBe(false);
    expect(monthlyFeesShown('takbull', true)).toBe(true);
    expect(cardLinkShown('takbull', true)).toBe(true);
    // Other providers are not held back.
    expect(monthlyFeesShown('grow', false)).toBe(true);
    expect(cardLinkShown('grow', false)).toBe(true);
    expect(monthlyFeesShown('ypay', true)).toBe(false);
  });

  it('sending the card link again reuses the page still waiting to be paid', async () => {
    const { db, client } = seed();
    const api = new MockTakbullApi();
    const spy = vi.spyOn(api, 'getPaymentPageRedirectUrl');
    const { provider: p } = provider(client, api);
    const params = { lineItem: { name: 'Ballet' }, amountMinor: 30000, currency: 'ILS', idempotencyKey: cardLinkRef(SCHEDULE, '2026-12'), metadata: { ...renewalMetadata, save_card: '1' as const }, saveCard: true };
    const first = await p.createCharge(params);
    const second = await p.createCharge(params);
    expect(second.pageUrl).toBe(first.pageUrl);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(db.tables.takbull_orders[0]).toMatchObject({ paid_for_period: '2026-12', save_card: true });
  });
});
