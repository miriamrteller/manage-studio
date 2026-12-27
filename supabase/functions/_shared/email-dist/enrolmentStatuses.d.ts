/** Every status an enrolment (engagement) can have. */
export declare const ENGAGEMENT_STATUSES: readonly ["pending_payment", "active", "admin_review", "pending_offer", "cancelled", "withdrawn", "pending_waiver"];
export type EngagementStatus = (typeof ENGAGEMENT_STATUSES)[number];
/** Enrolments that can still be cancelled because nothing has been paid. */
export declare const CANCELLABLE_PRE_PAYMENT_STATUSES: readonly ["pending_payment", "admin_review", "pending_offer"];
/** Enrolments that are still open: waiting to be paid, reviewed or offered, or active. */
export declare const NON_TERMINAL_ENGAGEMENT_STATUSES: readonly ["pending_payment", "admin_review", "pending_offer", "active"];
/** Statuses that block creating another enrolment for the same class and season. */
export declare const ENROLMENT_BLOCKING_DUPLICATE_STATUSES: readonly ["pending_payment", "admin_review", "pending_offer", "active", "pending_waiver"];
/**
 * Classes that still run: every class status but 'cancelled'. An enrolment counts as open only
 * while its class runs, so a cancelled class never keeps class settings or class wording on screen.
 */
export declare const RUNNING_CLASS_STATUSES: readonly ["active", "full"];
//# sourceMappingURL=enrolmentStatuses.d.ts.map