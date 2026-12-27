/**
 * Emails to a studio admin about a bug (owner, 24 and 27 Dec 2026: "transparent emails to the
 * admin if there's a bug, and when it is fixed"). Rules, as drawn and approved:
 *
 * - One pair per problem per studio: "we found it, we're fixing it", then "fixed". Never a third.
 * - Fixed before the first email went: one "found and fixed" email only.
 * - Only studios that reported it, or whose clients, money, data or pages were affected. Each
 *   studio's email has only its own details; no other studio is ever named.
 * - "Fixed" goes only once the fix is live and has stayed live for FIX_SETTLE_HOURS.
 *
 * The fix is live when the deployed code lists its GitHub issue in FIXED_BUGS: the PR that fixes
 * the bug adds the issue number here, so it goes live with that release, and a rolled-back
 * release takes it away again. Issue numbers only: no studio names or row ids (public repo).
 */

/** Release list id: studios get these emails from this release's day (releases.ts). */
export const BUG_NOTICE_RELEASE_ID = 'bug_emails'

/** Hours the fix must have been live before the "fixed" email goes. */
export const FIX_SETTLE_HOURS = 1

/** Longest text the sender may give for each part of a notice. */
export const BUG_NOTICE_LIMITS = { topic: 80, part: 400 } as const

/** GitHub issues whose fix is in this code. The fix PR adds its issue number. */
export const FIXED_BUGS: readonly number[] = []

export function bugIsFixed(issue: number, fixed: readonly number[] = FIXED_BUGS): boolean {
  return fixed.includes(issue)
}

/** What the studio is told, in one language. `todo` is empty when they need do nothing. */
export interface BugNoticeText {
  topic: string
  what_wrong: string
  affects: string
  meanwhile: string
  works_now: string
  todo: string
}

export type BugNoticeStep = 'confirmed' | 'fixed' | 'found_and_fixed'

/**
 * The next email for a notice, or null when none is due. `fixLiveSince` is when this code
 * first saw the fix live (null when it isn't, or not yet seen).
 */
export function nextBugEmail(
  n: { confirmed_sent_at: string | null; fixed_sent_at: string | null },
  fixLiveSince: string | null,
  now: Date,
): BugNoticeStep | null {
  if (n.fixed_sent_at) return null
  const settled = fixLiveSince !== null && now.getTime() - new Date(fixLiveSince).getTime() >= FIX_SETTLE_HOURS * 3600_000
  if (!n.confirmed_sent_at) return settled ? 'found_and_fixed' : fixLiveSince ? null : 'confirmed'
  return settled ? 'fixed' : null
}
