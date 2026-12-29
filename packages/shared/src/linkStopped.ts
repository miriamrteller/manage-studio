/**
 * A client's link that has stopped working (bug 24 Dec 2026: an old or broken link was a dead
 * end, "This payment link is not valid." with nothing to do next). One rule for which answers
 * from the class payment link's backend mean "this link has stopped", so the page can show the
 * polite "This link has stopped working" box with "Email me a new link" instead of an error.
 */

/** What prepare-enrolment-checkout answers when the link's token no longer opens the place. */
export const ENROLMENT_LINK_STOPPED_ERRORS = [
  'Valid enrolment token is required',
  'Token does not match engagement',
] as const;

/** True when an error from the class payment link means the link itself has stopped working. */
export function isEnrolmentLinkStopped(message: string | null | undefined): boolean {
  if (!message) return false;
  return ENROLMENT_LINK_STOPPED_ERRORS.some((m) => message.includes(m));
}

/** What job-payment-request-public answers when a /pay link's token opens no payment (replaced or removed). */
export const PAY_LINK_STOPPED_ERRORS = ['Payment request not found', 'Invalid request body'] as const;

/** True when an error from a /pay link means the link itself has stopped working. */
export function isPayLinkStopped(message: string | null | undefined): boolean {
  if (!message) return false;
  return PAY_LINK_STOPPED_ERRORS.some((m) => message.includes(m));
}

/** A new class payment link is emailed at most once per place in this many minutes. */
export const LINK_RESEND_COOLDOWN_MINUTES = 10;

/**
 * What the booking payment link answers once its time was let go (the package lets an unpaid time
 * go) or taken: the page offers "Pick another time", never a payment for a time that is gone.
 */
export const BOOKING_LET_GO_ERROR = 'This booking time is no longer held';

/** What the link answers for a booking that was cancelled (by the client or the studio). */
export const BOOKING_CANCELLED_ERROR = 'This booking was cancelled';

export function isBookingCancelled(message: string | null | undefined): boolean {
  return Boolean(message?.includes(BOOKING_CANCELLED_ERROR));
}

export function isBookingLetGo(message: string | null | undefined): boolean {
  return Boolean(message?.includes(BOOKING_LET_GO_ERROR));
}
