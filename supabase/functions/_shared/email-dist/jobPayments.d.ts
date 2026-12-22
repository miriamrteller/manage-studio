/** job_payment_requests.status. The database trigger enforces the moves between them. */
export declare const JOB_PAYMENT_REQUEST_STATUSES: readonly ["pending", "sent", "paid", "cancelled", "refunded_manual"];
export type JobPaymentRequestStatus = (typeof JOB_PAYMENT_REQUEST_STATUSES)[number];
/** The deposit percent a package uses when it has not set its own (offerings.deposit_percent NULL). */
export declare const USUAL_DEPOSIT_PERCENT = 30;
export interface DepositBalanceSplit {
    depositMinor: number;
    balanceMinor: number;
}
/**
 * Split a total into a deposit of `depositPercent` (1–99) and the balance. The deposit uses the
 * one deposit rule (quoteDepositMinor), so a quote and a payment request for the same price
 * always ask for the same deposit. Each part is at least one agora.
 */
export declare function splitDepositBalance(totalMinor: number, depositPercent: number): DepositBalanceSplit;
/** ISO date (YYYY-MM-DD) N days before a date, in the calendar of the given ISO date. */
export declare function isoDateMinusDays(isoDate: string, days: number): string;
//# sourceMappingURL=jobPayments.d.ts.map