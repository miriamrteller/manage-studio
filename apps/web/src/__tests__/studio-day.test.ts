/**
 * Payments count on the studio's day (Israel time), not the UTC day: a payment at
 * 00:30 Israel time on the 1st belongs to the 1st, in receipts and in every report.
 */
import { describe, expect, it } from 'vitest';
import { studioDate, studioDayStart } from '@shared/studioTime';
import { shouldIncludeInPaidDateFilter } from '@/features/finance-admin/lib/paymentsLogDisplay';
import { giPaymentRows } from '../../../../supabase/functions/_shared/invoicing/providers/green-invoice-document';

describe('studioDayStart', () => {
  it('starts a winter day at 22:00 UTC the evening before', () => {
    expect(studioDayStart('2027-01-01')).toBe('2026-12-31T22:00:00.000Z');
  });

  it('starts a summer day at 21:00 UTC the evening before', () => {
    expect(studioDayStart('2026-07-01')).toBe('2026-06-30T21:00:00.000Z');
  });

  it('handles the days the clocks change', () => {
    expect(studioDayStart('2026-03-27')).toBe('2026-03-26T22:00:00.000Z');
    expect(studioDayStart('2026-03-28')).toBe('2026-03-27T21:00:00.000Z');
    expect(studioDayStart('2026-10-25')).toBe('2026-10-24T21:00:00.000Z');
    expect(studioDayStart('2026-10-26')).toBe('2026-10-25T22:00:00.000Z');
  });

  it('is the first instant of that studio date', () => {
    const start = new Date(studioDayStart('2027-01-01'));
    expect(studioDate(start)).toBe('2027-01-01');
    expect(studioDate(new Date(start.getTime() - 1))).toBe('2026-12-31');
  });
});

describe('a payment just after midnight Israel time', () => {
  const paidAt = '2026-12-31T22:30:00Z'; // 00:30 on 1 January in Israel

  it('is in the new month in the payments log date filter', () => {
    expect(shouldIncludeInPaidDateFilter(paidAt, '2027-01-01', '2027-01-31')).toBe(true);
    expect(shouldIncludeInPaidDateFilter(paidAt, '2026-12-01', '2026-12-31')).toBe(false);
  });

  it('carries the Israel date on the Green Invoice receipt', () => {
    const [row] = giPaymentRows({ documentKind: 'sale', paymentMethod: 'cash', paidAt, totalAmountMinor: 10000 });
    expect(row.date).toBe('2027-01-01');
  });
});
