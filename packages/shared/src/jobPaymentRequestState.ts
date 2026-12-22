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

import { JOB_PAYMENT_REQUEST_STATUSES, type JobPaymentRequestStatus } from './jobPayments.js';

export type JobPaymentRequestEvent =
  | 'send_link'
  | 'payment_succeeded'
  | 'mark_paid_manual'
  | 'cancel'
  | 'reopen'
  | 'refund_manual';

const TRANSITIONS: Record<JobPaymentRequestStatus, Partial<Record<JobPaymentRequestEvent, JobPaymentRequestStatus>>> = {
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

export function isJobPaymentRequestStatus(value: unknown): value is JobPaymentRequestStatus {
  return typeof value === 'string' &&
    (JOB_PAYMENT_REQUEST_STATUSES as readonly string[]).includes(value);
}

/** Next status for an event, or null when the transition is illegal. */
export function nextJobPaymentRequestStatus(
  current: JobPaymentRequestStatus,
  event: JobPaymentRequestEvent,
): JobPaymentRequestStatus | null {
  return TRANSITIONS[current][event] ?? null;
}

export function canTransition(
  current: JobPaymentRequestStatus,
  event: JobPaymentRequestEvent,
): boolean {
  return nextJobPaymentRequestStatus(current, event) !== null;
}

/** Requests the client can still pay. */
export const COLLECTABLE_JOB_PAYMENT_STATUSES = ['pending', 'sent'] as const satisfies readonly JobPaymentRequestStatus[];

/** A charge may only be created while the request is still collectable. */
export function isCollectable(status: string): boolean {
  return (COLLECTABLE_JOB_PAYMENT_STATUSES as readonly string[]).includes(status);
}

/** Counts toward 'all paid' gating. refunded_manual does NOT — the money went back. */
export function isSettled(status: string): boolean {
  return status === 'paid';
}

/**
 * Gallery gating rule (pure mirror of job_payment_requests_all_paid()):
 * released when the admin released explicitly, or when at least one
 * non-cancelled request exists and every non-cancelled request is paid.
 */
export function isGalleryReleased(input: {
  releasedByAdminAt: string | null | undefined;
  requestStatuses: readonly JobPaymentRequestStatus[];
}): boolean {
  if (input.releasedByAdminAt) return true;
  const live = input.requestStatuses.filter((s) => s !== 'cancelled');
  if (live.length === 0) return false;
  return live.every(isSettled);
}

type RequestAmount = { status: string; amount_minor: number | string };

function totalMinorWhere(requests: ReadonlyArray<RequestAmount>, counts: (status: string) => boolean): number {
  return requests.reduce((sum, r) => (counts(r.status) ? sum + Number(r.amount_minor) : sum), 0);
}

/** Still to pay: the collectable requests. */
export function outstandingMinor(requests: ReadonlyArray<RequestAmount>): number {
  return totalMinorWhere(requests, isCollectable);
}

/** Paid and kept (a manual refund gave it back). */
export function paidMinor(requests: ReadonlyArray<RequestAmount>): number {
  return totalMinorWhere(requests, isSettled);
}

/** Asked for so far: still to pay or paid. */
export function requestedMinor(requests: ReadonlyArray<RequestAmount>): number {
  return totalMinorWhere(requests, (status) => isCollectable(status) || isSettled(status));
}

/**
 * Less than a payment due was paid (owner, 22 Dec 2026): the request is paid for what came in
 * and the rest becomes a new payment due, so it stays owed.
 */
export function isPartOfRequest(paidMinor: number | null | undefined, dueMinor: number): boolean {
  return paidMinor != null && paidMinor > 0 && paidMinor < dueMinor;
}
