/**
 * Job (shoot) payment helpers shared by the admin panel and the edge functions.
 * Minor units throughout (agorot). One deposit rule for every deposit (owner, 22 Dec 2026:
 * written once): quoteDepositMinor, the same sum the database uses for quotes. The balance
 * absorbs the remainder so deposit + balance === total exactly.
 */
import { quoteDepositMinor } from './quote-pricing.js';

/** job_payment_requests.status. The database trigger enforces the moves between them. */
export const JOB_PAYMENT_REQUEST_STATUSES = ['pending', 'sent', 'paid', 'cancelled', 'refunded_manual'] as const;
export type JobPaymentRequestStatus = (typeof JOB_PAYMENT_REQUEST_STATUSES)[number];

/** The deposit percent a package uses when it has not set its own (offerings.deposit_percent NULL). */
export const USUAL_DEPOSIT_PERCENT = 30;

export interface DepositBalanceSplit {
  depositMinor: number;
  balanceMinor: number;
}

/**
 * Split a total into a deposit of `depositPercent` (1–99) and the balance. The deposit uses the
 * one deposit rule (quoteDepositMinor), so a quote and a payment request for the same price
 * always ask for the same deposit. Each part is at least one agora.
 */
export function splitDepositBalance(totalMinor: number, depositPercent: number): DepositBalanceSplit {
  if (!Number.isInteger(totalMinor) || totalMinor <= 0) {
    throw new Error('splitDepositBalance: totalMinor must be a positive integer');
  }
  if (!Number.isInteger(depositPercent) || depositPercent <= 0 || depositPercent >= 100) {
    throw new Error('splitDepositBalance: depositPercent must be between 1 and 99');
  }
  if (totalMinor < 2) return { depositMinor: totalMinor, balanceMinor: 0 };
  const depositMinor = Math.min(totalMinor - 1, Math.max(1, quoteDepositMinor(totalMinor, depositPercent)));
  return { depositMinor, balanceMinor: totalMinor - depositMinor };
}

/** ISO date (YYYY-MM-DD) N days before a date, in the calendar of the given ISO date. */
export function isoDateMinusDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d);
  return new Date(utc - days * 86_400_000).toISOString().slice(0, 10);
}
