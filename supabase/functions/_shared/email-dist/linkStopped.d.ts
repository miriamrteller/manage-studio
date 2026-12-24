/**
 * A client's link that has stopped working (bug 24 Dec 2026: an old or broken link was a dead
 * end, "This payment link is not valid." with nothing to do next). One rule for which answers
 * from the class payment link's backend mean "this link has stopped", so the page can show the
 * polite "This link has stopped working" box with "Email me a new link" instead of an error.
 */
/** What prepare-enrolment-checkout answers when the link's token no longer opens the place. */
export declare const ENROLMENT_LINK_STOPPED_ERRORS: readonly ["Valid enrolment token is required", "Token does not match engagement"];
/** True when an error from the class payment link means the link itself has stopped working. */
export declare function isEnrolmentLinkStopped(message: string | null | undefined): boolean;
/** What job-payment-request-public answers when a /pay link's token opens no payment (replaced or removed). */
export declare const PAY_LINK_STOPPED_ERRORS: readonly ["Payment request not found", "Invalid request body"];
/** True when an error from a /pay link means the link itself has stopped working. */
export declare function isPayLinkStopped(message: string | null | undefined): boolean;
/** A new class payment link is emailed at most once per place in this many minutes. */
export declare const LINK_RESEND_COOLDOWN_MINUTES = 10;
//# sourceMappingURL=linkStopped.d.ts.map