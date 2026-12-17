/**
 * What an enrolment is charged comes from one place (packages/shared/src/classCharge.ts).
 * These check the rule itself, and that the screens and emails that used to work it out
 * on their own now give the same amount as checkout. Fakes only.
 * Run: pnpm -C apps/web test class-charge.test.ts
 */
import { describe, expect, it } from 'vitest';
import {
  enrolmentFirstPayment,
  savedEnrolmentFirstPayment,
  termMonthlyPayment,
  engagementDiscountFromRow,
  type ChosenTermPrice,
} from '@shared/classCharge';
import { makeGrowFakeService } from './helpers/growFakeService';
import { loadEnrolmentFirstPayment } from '../../../../supabase/functions/_shared/payments/enrolment-first-payment.ts';
import { resolveEnrolmentPaymentEmailDetails } from '../../../../supabase/functions/_shared/enrolment-payment-email.ts';
import { loadOwedItems } from '../../../../supabase/functions/_shared/owed/load-owed.ts';
import { openItemsFrom } from '@/features/finance/hooks/usePayableItems';

const TENANT = '00000000-0000-0000-0000-0000000000aa';
const OFFERING = '22222222-2222-2222-2222-222222222222';
const ENGAGEMENT = '11111111-1111-1111-1111-111111111111';
const PERSON = '33333333-3333-3333-3333-333333333333';

const CLASS_PRICE = 22000;

const SAVED_TERM = {
  plan: 'monthly',
  classCount: 17,
  listPerClassMinor: 6000,
  perClassMinor: 6000,
  early: false,
  sisterPct: 0,
  termTotalMinor: 102000,
  months: ['2027-01', '2027-02', '2027-03', '2027-04'],
  monthlyMinor: 25500,
  upfrontPct: 5,
  upfrontMinor: 97000,
  trialCreditMinor: 0,
  firstPaymentMinor: { monthly: 25500, upfront: 97000 },
  trialPaymentId: null,
};

const SIBLING_AND_COUPON = {
  discount_minor: 3000,
  first_discount_minor: 1000,
  discount_lines: [
    { kind: 'sibling', amount_minor: 2000 },
    { kind: 'coupon', amount_minor: 1000 },
    { kind: 'coupon', amount_minor: 1000, first_only: true },
  ],
};

describe('enrolmentFirstPayment', () => {
  it('takes every discount off the class price', () => {
    expect(enrolmentFirstPayment({ classPriceMinor: CLASS_PRICE, term: null, discountRow: SIBLING_AND_COUPON }))
      .toMatchObject({ listMinor: CLASS_PRICE, amountMinor: CLASS_PRICE - 4000 });
  });

  it('uses the term plan and keeps only client and coupon discounts on it', () => {
    const term: ChosenTermPrice = { plan: 'upfront', firstPaymentMinor: { monthly: 25500, upfront: 97000 } };
    const first = enrolmentFirstPayment({ classPriceMinor: CLASS_PRICE, term, discountRow: SIBLING_AND_COUPON });
    expect(first.listMinor).toBe(97000);
    expect(first.amountMinor).toBe(97000 - 2000);
    expect(first.discount.lines.map((line) => line.kind)).toEqual(['coupon', 'coupon']);
  });

  it('never goes below zero', () => {
    expect(enrolmentFirstPayment({ classPriceMinor: 500, term: null, discountRow: SIBLING_AND_COUPON }).amountMinor).toBe(0);
  });

  it('reads the saved term price from the enrolment', () => {
    expect(savedEnrolmentFirstPayment({ ...SIBLING_AND_COUPON, term_price: SAVED_TERM }, CLASS_PRICE).amountMinor)
      .toBe(25500 - 2000);
  });
});

describe('termMonthlyPayment', () => {
  it('takes only an every-payment client discount or coupon off each month', () => {
    expect(termMonthlyPayment(25500, engagementDiscountFromRow(SIBLING_AND_COUPON))).toBe(25500 - 1000);
  });
});

describe('every reader gives the same first payment as checkout', () => {
  const engagement = {
    id: ENGAGEMENT,
    tenant_id: TENANT,
    person_id: PERSON,
    offering_id: OFFERING,
    status: 'pending_payment',
    ...SIBLING_AND_COUPON,
    term_price: SAVED_TERM,
  };
  const checkoutAmount = savedEnrolmentFirstPayment(engagement, CLASS_PRICE).amountMinor;

  it('the loader used by emails', async () => {
    const { service } = makeGrowFakeService({ tables: { engagements: [engagement] } });
    expect((await loadEnrolmentFirstPayment(service, ENGAGEMENT, CLASS_PRICE)).amountMinor).toBe(checkoutAmount);
  });

  it('the enrolment payment email (it used to show the class price for term-priced classes)', async () => {
    const { service } = makeGrowFakeService({
      tables: {
        engagements: [engagement],
        offerings: [{ id: OFFERING, tenant_id: TENANT, name: 'Ballet', price_minor: CLASS_PRICE, currency: 'ILS' }],
        tenants: [{ id: TENANT, currency: 'ILS', language_default: 'en' }],
      },
    });
    const details = await resolveEnrolmentPaymentEmailDetails(service, {
      tenantId: TENANT,
      offeringId: OFFERING,
      engagementId: ENGAGEMENT,
      studentName: 'Pupil',
      language: 'en',
    });
    expect(details?.amountMinor).toBe(checkoutAmount);
  });

  it('Record a payment (it used to ignore term pricing)', () => {
    const [item] = openItemsFrom(
      [{ ...engagement, offering: { id: OFFERING, name: 'Ballet', price_minor: CLASS_PRICE, billing_mode: 'recurring' } }],
      [],
    );
    expect(item.amountMinor).toBe(checkoutAmount);
  });

  it('Owed to you', async () => {
    const { service } = makeGrowFakeService({
      tables: {
        engagements: [
          {
            ...engagement,
            billing_status: null,
            created_at: '2026-12-01T00:00:00Z',
            updated_at: null,
            person: { name: 'Pupil' },
            offering: { name: 'Ballet', price_minor: CLASS_PRICE, currency: 'ILS' },
            billing_schedule: null,
          },
        ],
      },
    });
    const [item] = await loadOwedItems(service, { tenantId: TENANT, currency: 'ILS', personId: null });
    expect(item.amountMinor).toBe(checkoutAmount);
  });
});
