import { studioDate } from '../studioTime.js';

/**
 * The year in an email's footer (© year). Email shells are built once and committed, so the year
 * is left as this placeholder and filled in when each email is sent: the same source always builds
 * the same files, and emails show the right year without a rebuild each January (1 Jan 2027).
 */
export const EMAIL_YEAR_PLACEHOLDER = '{{YEAR}}';

/** The studio's year (Israel time) at an instant, now by default. */
export function emailYear(now: Date = new Date()): string {
  return studioDate(now).slice(0, 4);
}

/** Fill the footer year of a built shell. */
export function fillEmailYear(html: string, now: Date = new Date()): string {
  return html.split(EMAIL_YEAR_PLACEHOLDER).join(emailYear(now));
}
