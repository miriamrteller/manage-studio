/**
 * Job payment request state machine and amounts: pure, no I/O.
 *
 * The BEFORE UPDATE trigger in supabase/migrations/20261030000200_job_payment_requests.sql
 * enforces the same transitions; job-payment-request-state.test.ts checks them.
 *
 *   pending ──send──▶ sent ──pay──▶ paid ──manual refund──▶ refunded_manual
 *      │  ▲             │
 *      │  └──reopen─────┤
 *      ├──pay───────────┘ (manual cash/bank, or client paid an unsent link)
 *      └──cancel──▶ cancelled ──reopen──▶ pending
 */
import { type JobPaymentRequestStatus } from './jobPayments.js';
export type JobPaymentRequestEvent = 'send_link' | 'payment_succeeded' | 'mark_paid_manual' | 'cancel' | 'reopen' | 'refund_manual';
export declare function isJobPaymentRequestStatus(value: unknown): value is JobPaymentRequestStatus;
/** Next status for an event, or null when the transition is illegal. */
export declare function nextJobPaymentRequestStatus(current: JobPaymentRequestStatus, event: JobPaymentRequestEvent): JobPaymentRequestStatus | null;
export declare function canTransition(current: JobPaymentRequestStatus, event: JobPaymentRequestEvent): boolean;
/** Requests the client can still pay. */
export declare const COLLECTABLE_JOB_PAYMENT_STATUSES: readonly ["pending", "sent"];
/** A charge may only be created while the request is still collectable. */
export declare function isCollectable(status: string): boolean;
/** Counts toward 'all paid' gating. refunded_manual does NOT — the money went back. */
export declare function isSettled(status: string): boolean;
/**
 * Gallery gating rule (pure mirror of job_payment_requests_all_paid()):
 * released when the admin released explicitly, or when at least one
 * non-cancelled request exists and every non-cancelled request is paid.
 */
export declare function isGalleryReleased(input: {
    releasedByAdminAt: string | null | undefined;
    requestStatuses: readonly JobPaymentRequestStatus[];
}): boolean;
type RequestAmount = {
    status: string;
    amount_minor: number | string;
};
/** Still to pay: the collectable requests. */
export declare function outstandingMinor(requests: ReadonlyArray<RequestAmount>): number;
/** Paid and kept (a manual refund gave it back). */
export declare function paidMinor(requests: ReadonlyArray<RequestAmount>): number;
/** Asked for so far: still to pay or paid. */
export declare function requestedMinor(requests: ReadonlyArray<RequestAmount>): number;
/**
 * Less than a payment due was paid (owner, 22 Dec 2026): the request is paid for what came in
 * and the rest becomes a new payment due, so it stays owed.
 */
export declare function isPartOfRequest(paidMinor: number | null | undefined, dueMinor: number): boolean;
export {};
//# sourceMappingURL=jobPaymentRequestState.d.ts.map