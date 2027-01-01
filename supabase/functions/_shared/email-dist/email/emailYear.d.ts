/**
 * The year in an email's footer (© year). Email shells are built once and committed, so the year
 * is left as this placeholder and filled in when each email is sent: the same source always builds
 * the same files, and emails show the right year without a rebuild each January (1 Jan 2027).
 */
export declare const EMAIL_YEAR_PLACEHOLDER = "{{YEAR}}";
/** The studio's year (Israel time) at an instant, now by default. */
export declare function emailYear(now?: Date): string;
/** Fill the footer year of a built shell. */
export declare function fillEmailYear(html: string, now?: Date): string;
//# sourceMappingURL=emailYear.d.ts.map