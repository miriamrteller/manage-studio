/* @ts-self-types="./jobPaymentRequestState.d.ts" */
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
import { JOB_PAYMENT_REQUEST_STATUSES } from './jobPayments.js';
const TRANSITIONS = {
    pending: {
        send_link: 'sent',
        payment_succeeded: 'paid',
        mark_paid_manual: 'paid',
        cancel: 'cancelled',
    },
    sent: {
        // Re-sending keeps the row 'sent' (sent_at refreshes); modelled as a self-loop.
        send_link: 'sent',
        payment_succeeded: 'paid',
        mark_paid_manual: 'paid',
        cancel: 'cancelled',
        reopen: 'pending',
    },
    paid: {
        refund_manual: 'refunded_manual',
    },
    cancelled: {
        reopen: 'pending',
    },
    refunded_manual: {},
};
export function isJobPaymentRequestStatus(value) {
    return typeof value === 'string' &&
        JOB_PAYMENT_REQUEST_STATUSES.includes(value);
}
/** Next status for an event, or null when the transition is illegal. */
export function nextJobPaymentRequestStatus(current, event) {
    return TRANSITIONS[current][event] ?? null;
}
export function canTransition(current, event) {
    return nextJobPaymentRequestStatus(current, event) !== null;
}
/** Requests the client can still pay. */
export const COLLECTABLE_JOB_PAYMENT_STATUSES = ['pending', 'sent'];
/** A charge may only be created while the request is still collectable. */
export function isCollectable(status) {
    return COLLECTABLE_JOB_PAYMENT_STATUSES.includes(status);
}
/** Counts toward 'all paid' gating. refunded_manual does NOT — the money went back. */
export function isSettled(status) {
    return status === 'paid';
}
/**
 * Gallery gating rule (pure mirror of job_payment_requests_all_paid()):
 * released when the admin released explicitly, or when at least one
 * non-cancelled request exists and every non-cancelled request is paid.
 */
export function isGalleryReleased(input) {
    if (input.releasedByAdminAt)
        return true;
    const live = input.requestStatuses.filter((s) => s !== 'cancelled');
    if (live.length === 0)
        return false;
    return live.every(isSettled);
}
function totalMinorWhere(requests, counts) {
    return requests.reduce((sum, r) => (counts(r.status) ? sum + Number(r.amount_minor) : sum), 0);
}
/** Still to pay: the collectable requests. */
export function outstandingMinor(requests) {
    return totalMinorWhere(requests, isCollectable);
}
/** Paid and kept (a manual refund gave it back). */
export function paidMinor(requests) {
    return totalMinorWhere(requests, isSettled);
}
/** Asked for so far: still to pay or paid. */
export function requestedMinor(requests) {
    return totalMinorWhere(requests, (status) => isCollectable(status) || isSettled(status));
}
/**
 * Less than a payment due was paid (owner, 22 Dec 2026): the request is paid for what came in
 * and the rest becomes a new payment due, so it stays owed.
 */
export function isPartOfRequest(paidMinor, dueMinor) {
    return paidMinor != null && paidMinor > 0 && paidMinor < dueMinor;
}
