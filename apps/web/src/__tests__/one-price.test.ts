/**
 * One price everywhere (owner, 17 Dec 2026): "make sure we only have a single source of truth".
 * Nechama's class showed ₪220, ₪185, ₪175 and ₪210 in different places; she pays ₪190 a month
 * (₪900 for the whole term up front). And a month paid in parts stays owed until it is paid.
 * Run: pnpm -C apps/web test one-price.test.ts
 */
import { describe, it, expect } from 'vitest';
import {
  firstPaymentPeriod,
  savedEnrolmentFirstPayment,
  savedEnrolmentMonthlyPayment,
  ownUpfrontFromMonthly,
  withOwnMonthlyPrice,
} from '@shared/classCharge';
import { computeTermPrice, type TermPrice } from '@shared/termPricing';
import { owedItemsFrom } from '@shared/owed';
import { openItemsFrom } from '@/features/finance/hooks/usePayableItems';
import { recordPaymentRequest } from '@/features/finance/components/RecordAnyPaymentForm';

const enrolmentFirstPaymentMinor = (row: Parameters<typeof savedEnrolmentFirstPayment>[0], price: number) =>
  savedEnrolmentFirstPayment(row, price).amountMinor;
const enrolmentMonthlyMinor = savedEnrolmentMonthlyPayment;

const TERM = {
  plan: 'monthly',
  classCount: 16,
  perClassMinor: 5850,
  listPerClassMinor: 6500,
  early: true,
  sisterPct: 0,
  termTotalMinor: 93600,
  months: ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04'],
  monthlyMinor: 18500,
  upfrontPct: 5,
  upfrontMinor: 88500,
  trialCreditMinor: 0,
  trialPaymentId: null,
  firstPaymentMinor: { monthly: 18500, upfront: 88500 },
};

describe('one calculator for what a class costs', () => {
  it('Nechama before the fix: list price ₪220 with a ₪10 client line on a ₪185 term → ₪175 everywhere, never ₪220', () => {
    const row = { term_price: TERM, discount_minor: 1000, discount_lines: [{ kind: 'client', amount_minor: 1000 }] };
    expect(enrolmentFirstPaymentMinor(row, 22000)).toBe(17500);
    expect(enrolmentMonthlyMinor(row, 22000)).toBe(17500);
  });

  it('an own price a month replaces the term price and the client line', () => {
    const row = {
      term_price: withOwnMonthlyPrice(TERM as unknown as TermPrice, 19000, 500),
      own_monthly_minor: 19000,
      discount_lines: [],
    };
    expect(enrolmentFirstPaymentMinor(row, 22000)).toBe(19000);
    expect(enrolmentMonthlyMinor(row, 22000)).toBe(19000);
  });

  it('up front with an own price: ₪190 × 5 = ₪950, 5% off = ₪902.50, rounded down to ₪900', () => {
    const own = withOwnMonthlyPrice(TERM as unknown as TermPrice, 19000, 500);
    expect(own.upfrontMinor).toBe(90000);
    expect(own.firstPaymentMinor).toEqual({ monthly: 19000, upfront: 90000 });
    expect(own.termMonthlyMinor).toBe(18500);
    const upfront = { term_price: { ...own, plan: 'upfront' }, own_monthly_minor: 19000 };
    expect(enrolmentFirstPaymentMinor(upfront, 22000)).toBe(90000);
  });

  it('the studio can set its own up-front price: ₪190 a month, ₪940 up front (owner, 21 Dec 2026)', () => {
    const own = withOwnMonthlyPrice(TERM as unknown as TermPrice, 19000, 500, 94000);
    expect(own.upfrontMinor).toBe(94000);
    expect(own.firstPaymentMinor).toEqual({ monthly: 19000, upfront: 94000 });
    expect(withOwnMonthlyPrice(TERM as unknown as TermPrice, 19000, 500, null).upfrontMinor).toBe(90000);
    expect(ownUpfrontFromMonthly(19000, TERM as unknown as TermPrice, 500)).toBe(90000);
  });

  it('the pay page works it out the same way (computeTermPrice + own price)', () => {
    const price = computeTermPrice({
      rules: { upfront_discount_pct: 5, round_minor: 500, early_enrol_by: null, early_until: null, sibling_discount_pct: 0, sibling_from: 2 },
      pricePerClassMinor: 6500,
      earlyPricePerClassMinor: null,
      classDates: ['2026-12-16', '2027-01-06', '2027-02-03', '2027-03-03', '2027-04-07'],
      familyFirstEnrolledOn: null,
      sisterPosition: 1,
      trialCreditMinor: 0,
    })!;
    expect(withOwnMonthlyPrice(price, 19000, 500).firstPaymentMinor.monthly).toBe(19000);
    expect(withOwnMonthlyPrice(price, null, 500)).toBe(price);
  });

  it('a class without term pricing: own price, else class price less its discount', () => {
    expect(enrolmentFirstPaymentMinor({ discount_minor: 2000 }, 22000)).toBe(20000);
    expect(enrolmentFirstPaymentMinor({ discount_minor: 2000, own_monthly_minor: 19000 }, 22000)).toBe(19000);
    expect(enrolmentMonthlyMinor({ discount_minor: 2000 }, 22000)).toBe(20000);
  });

  it('the month a first payment pays', () => {
    expect(firstPaymentPeriod({ term_price: TERM }, '2026-12-17')).toBe('2026-12');
    expect(firstPaymentPeriod({ term_price: { ...TERM, plan: 'upfront' } }, '2026-12-17')).toBe('term');
    expect(firstPaymentPeriod({}, '2026-12-17')).toBe('2026-12');
  });
});

describe('a month paid in parts', () => {
  const balance = {
    engagement_id: 'eng-1',
    period: '2026-12',
    due_minor: 19000,
    paid_minor: 10000,
    left_minor: 9000,
    first_paid_at: '2026-12-17T08:00:00Z',
    engagement: {
      id: 'eng-1',
      person_id: 'p-1',
      status: 'active',
      person: { name: 'Nechama' },
      offering: { name: 'Kita 3-5', currency: 'ILS' },
    },
  };

  it('what is left stays on Owed to you', () => {
    const items = owedItemsFrom({
      requests: [],
      engagements: [],
      engagementsWithRequests: new Set(),
      photoOrderRequests: new Set(),
      proofs: new Set(),
      defaultCurrency: 'ILS',
      balances: [balance, { ...balance, period: '2027-01', paid_minor: 19000, left_minor: 0 }],
    });
    expect(items).toEqual([
      expect.objectContaining({ key: 'part:eng-1:2026-12', kind: 'month_part', amountMinor: 9000, paidMinor: 10000, dueMinor: 19000 }),
    ]);
  });

  it('Record a payment offers the rest of the month, and sends the month with it', () => {
    const items = openItemsFrom(
      [
        {
          id: 'eng-1',
          status: 'active',
          own_monthly_minor: 19000,
          offering: { id: 'o-1', name: 'Kita 3-5', price_minor: 22000, billing_mode: 'recurring' },
          billing_schedule: { amount_minor: 19000, next_billing_date: '2026-12-01' },
        },
      ],
      [],
      [balance],
    );
    // The month the plan is on is partly paid: only its rest is offered, not a second full month.
    expect(items).toEqual([expect.objectContaining({ kind: 'part', key: 'part:eng-1:2026-12', amountMinor: 9000 })]);
    const request = recordPaymentRequest({
      payer: { personId: 'p-1', name: 'Nechama' },
      item: items[0],
      amountMinor: 9000,
      method: 'cash',
      note: '',
      paidOn: '2026-12-17',
      today: '2026-12-17',
      sendConfirmation: true,
    });
    expect(request).toEqual({ fn: 'record-payment', body: { engagement_id: 'eng-1', period: '2026-12', amount_minor: 9000, method: 'cash' } });
  });

  it('a monthly plan with nothing part-paid offers its own amount', () => {
    const items = openItemsFrom(
      [
        {
          id: 'eng-2',
          status: 'active',
          term_price: TERM,
          offering: { id: 'o-1', name: 'Kita 3-5', price_minor: 22000, billing_mode: 'recurring' },
          billing_schedule: { amount_minor: null, next_billing_date: '2027-01-01' },
        },
      ],
      [],
    );
    expect(items).toEqual([expect.objectContaining({ kind: 'monthly', amountMinor: 18500 })]);
  });
});
