/* @ts-self-types="./enrolmentStatuses.d.ts" */
/** Every status an enrolment (engagement) can have. */
export const ENGAGEMENT_STATUSES = [
    'pending_payment',
    'active',
    'admin_review',
    'pending_offer',
    'cancelled',
    'withdrawn',
    'pending_waiver',
];
/** Enrolments that can still be cancelled because nothing has been paid. */
export const CANCELLABLE_PRE_PAYMENT_STATUSES = [
    'pending_payment',
    'admin_review',
    'pending_offer',
];
/** Enrolments that are still open: waiting to be paid, reviewed or offered, or active. */
export const NON_TERMINAL_ENGAGEMENT_STATUSES = [
    ...CANCELLABLE_PRE_PAYMENT_STATUSES,
    'active',
];
/** Statuses that block creating another enrolment for the same class and season. */
export const ENROLMENT_BLOCKING_DUPLICATE_STATUSES = [
    ...NON_TERMINAL_ENGAGEMENT_STATUSES,
    'pending_waiver',
];
/**
 * Classes that still run: every class status but 'cancelled'. An enrolment counts as open only
 * while its class runs, so a cancelled class never keeps class settings or class wording on screen.
 */
export const RUNNING_CLASS_STATUSES = ['active', 'full'];
