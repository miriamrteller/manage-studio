import type { PaymentLogRow } from '@shared/schemas';
import { studioMonth } from '@shared/studioTime';

/**
 * Pure aggregations for the finance charts and the VAT-period summary.
 * Amounts are gross minor units; refunds are negative rows and count against their month.
 */

/** The last `count` months ending with the month of `reference`, oldest first (YYYY-MM). */
export function lastMonths(count: number, reference: Date = new Date()): string[] {
  const [y, m] = studioMonth(reference).split('-').map(Number);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

export interface MonthTotal {
  month: string;
  /** Money received (sales). */
  paidMinor: number;
  /** Refunds (negative). */
  refundsMinor: number;
  /** paid + refunds. */
  netMinor: number;
}

export function revenueByMonth(rows: PaymentLogRow[], months: string[]): MonthTotal[] {
  const map = new Map(months.map((month) => [month, { month, paidMinor: 0, refundsMinor: 0, netMinor: 0 }]));
  for (const row of rows) {
    if (!row.paid_at) continue;
    const bucket = map.get(studioMonth(new Date(row.paid_at)));
    if (!bucket) continue;
    if (row.total_amount_minor < 0) bucket.refundsMinor += row.total_amount_minor;
    else bucket.paidMinor += row.total_amount_minor;
    bucket.netMinor += row.total_amount_minor;
  }
  return months.map((m) => map.get(m)!);
}

export interface MethodTotal {
  method: string;
  totalMinor: number;
  count: number;
}

/** Net received per payment method, largest first. Unknown method → "other". */
export function revenueByMethod(rows: PaymentLogRow[]): MethodTotal[] {
  const map = new Map<string, MethodTotal>();
  for (const row of rows) {
    const method = row.payment_method ?? 'other';
    const entry = map.get(method) ?? { method, totalMinor: 0, count: 0 };
    entry.totalMinor += row.total_amount_minor;
    if (row.total_amount_minor > 0) entry.count += 1;
    map.set(method, entry);
  }
  return [...map.values()].sort((a, b) => b.totalMinor - a.totalMinor);
}

// The VAT period figures moved to packages/shared (28 Dec 2026): one rule for the card and the AI link.
export { summariseVatPeriod, type VatPeriodSummary } from '@shared/vatPeriodSummary';

/** The smallest top of a money axis, in major units (e.g. ₪1,000), so an empty or tiny chart still reads as money. */
export const MIN_MONEY_AXIS_MAJOR = 1000;

/**
 * Round ticks for a money axis (major units), always including 0.
 * The chart library's own scale fits the data, so with no payments it showed ₪0–₪4 and
 * with small totals it showed fractions that rounded into repeated labels. This picks a
 * "nice" step (1, 2, 2.5 or 5 × a power of ten, never below 1) over at least
 * 0…MIN_MONEY_AXIS_MAJOR, and reaches below zero only when a month's refunds exceed its income.
 */
export function moneyAxisTicks(values: number[], targetTicks = 4, minTop = MIN_MONEY_AXIS_MAJOR): number[] {
  const finite = values.filter((v) => Number.isFinite(v));
  const top = Math.max(minTop, ...finite);
  const bottom = Math.min(0, ...finite);
  const rough = (top - bottom) / targetTicks;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, ([1, 2, 2.5, 5, 10].map((f) => f * power).find((s) => s >= rough) ?? 10 * power));
  const first = Math.floor(bottom / step);
  const ticks: number[] = [];
  for (let i = first; ticks.length === 0 || ticks[ticks.length - 1] < top; i += 1) ticks.push(i * step);
  return ticks;
}
