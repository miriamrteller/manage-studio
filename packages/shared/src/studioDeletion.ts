/**
 * Deleting a studio that stopped paying (owner, 31 Dec 2026). One rule, used by the daily job,
 * the Platform page and the screens; the database keeps the same day counts in
 * private.studio_deletion_close_days (studioDeletion.test.ts checks they match).
 *
 * Day 0 is the day the studio stopped paying (stoppedPayingAt in platformPlan.ts): a free trial
 * that ended without a plan, a cancelled plan that ran out, or a card declined on every try.
 * - 90 days for a trial or a cancelled plan. A studio that paid us, didn't cancel, and whose card
 *   stopped working gets one more month: 120 days ("a gift for a real client").
 * - Emails 30, 7 and 1 days before closing. The 7-day email carries the studio's files.
 * - On the day, the studio is closed only if the files email was delivered, and the closing email
 *   goes with the files. Paying in the next 48 hours opens everything again; after that the
 *   studio is deleted for good and its web address is freed.
 * - The private link to the files works until 30 days after closing.
 * - One encrypted copy is kept for HQ for 13 months after deletion, like the monthly backups.
 */

export type DeletionReason = 'trial' | 'cancelled' | 'unpaid';

/** Days from day 0 to closing. */
export const DELETE_AFTER_DAYS = 90;
/** The extra month for a studio that paid and whose card stopped working. */
export const DECLINED_CARD_EXTRA_DAYS = 30;
/** Days before closing that each warning email goes. The second carries the files. */
export const DELETION_EMAIL_DAYS_BEFORE = [30, 7, 1] as const;
/** Hours after the closing email that paying still opens everything again. */
export const RESTORE_HOURS = 48;
/** Days after closing that the private link to the files keeps working. */
export const FILES_LINK_DAYS_AFTER_CLOSING = 30;
/** Months after deletion that HQ keeps the one encrypted copy. */
export const KEPT_COPY_MONTHS = 13;
/** Existing studios are told 30 days before any of this applies (terms §11). */
export const DELETION_NOTICE_DAYS = 30;
/** A ZIP up to this size also goes as an attachment. Cloudflare Email allows 25 MiB in total, base64 adds a third. */
export const FILES_ATTACH_MAX_BYTES = 15 * 1024 * 1024;

const DAY = 86_400_000;

/** Days from day 0 to closing, for this studio. */
export function closeAfterDays(reason: DeletionReason, paidBefore: boolean): number {
  return DELETE_AFTER_DAYS + (reason === 'unpaid' && paidBefore ? DECLINED_CARD_EXTRA_DAYS : 0);
}

export interface DeletionSchedule {
  /** Warning emails, in order (ISO). The second carries the files. */
  emails: [string, string, string];
  /** The studio closes (only once the files email was delivered). */
  closesAt: string;
  /** Deleted for good, at the earliest: the restore window after the closing email. */
  deletedFrom: string;
  /** The private link to the files stops. */
  linkEndsAt: string;
}

/** When each step happens for a studio that stopped paying at `stoppedAt` (ms). */
export function deletionSchedule(stoppedAt: number, reason: DeletionReason, paidBefore: boolean): DeletionSchedule {
  const close = stoppedAt + closeAfterDays(reason, paidBefore) * DAY;
  const at = (ms: number) => new Date(ms).toISOString();
  const [a, b, c] = DELETION_EMAIL_DAYS_BEFORE.map((d) => at(close - d * DAY));
  return {
    emails: [a as string, b as string, c as string],
    closesAt: at(close),
    deletedFrom: at(close + RESTORE_HOURS * 3_600_000),
    linkEndsAt: at(close + FILES_LINK_DAYS_AFTER_CLOSING * DAY),
  };
}

/** Day 0 for deletion: never before an existing studio's notice has run its 30 days. */
export function deletionDayZero(stoppedAt: number, noticeSentAt: string | null, needsNotice: boolean): number | null {
  if (!needsNotice) return stoppedAt;
  if (!noticeSentAt) return null;
  return Math.max(stoppedAt, Date.parse(noticeSentAt) + DELETION_NOTICE_DAYS * DAY);
}

/** Why a studio is never deleted on its own (the database decides: private.studio_deletion_hold). */
export const DELETION_HOLDS = [
  'hq',
  'kept',
  'set_up_by_opalswift',
  'running_plan',
  'took_money',
  'no_notice',
  'not_delivered',
] as const;
export type DeletionHold = (typeof DELETION_HOLDS)[number];
