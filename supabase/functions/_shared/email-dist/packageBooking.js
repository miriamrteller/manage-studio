/* @ts-self-types="./packageBooking.d.ts" */
/**
 * How clients book a package (owner, 22 Dec 2026: "Build classes, bookings and quotes as drawn").
 * One rule, used by the Book page, the home page and the Packages page.
 *
 * - book:    the client picks a free time and books it online.
 * - quote:   the client sends a request; the studio sends a quote (deposit, then balance).
 * - enquire: the client sends an enquiry about the package.
 *
 * Each package can choose (offerings.quote_request, offerings.online_booking). A package that has
 * not chosen (quote_request null) follows the studio's ticks, as before: a studio with Projects
 * ticked takes quote requests, any other studio follows the package's "book online" switch.
 * Quotes only exist in a studio with Projects ticked.
 */
import { splitDepositBalance, USUAL_DEPOSIT_PERCENT } from './jobPayments.js';
export function packageBookingMode(pkg, studioTakesQuotes) {
    if (studioTakesQuotes && pkg.quote_request !== false)
        return 'quote';
    return pkg.online_booking ? 'book' : 'enquire';
}
/**
 * Whether the studio takes bookings at set times, so it needs booking hours and "Book for a
 * client". Appointments ticked, and either no Projects tick or packages that choose for
 * themselves (a projects studio can then sell some packages at a time).
 */
export function studioBooksTimes(modes, packagesChoose) {
    return modes.appointments && (!modes.projects || packagesChoose);
}
/**
 * What a client pays when they book a package at a time (owner, 22 Dec 2026, step 3): the full
 * price, or the package's deposit with the rest due on the day. The same one deposit rule as
 * quotes (splitDepositBalance). A deposit of 0% or 100% means the full price now.
 */
export function bookingPayment(pkg, totalMinor) {
    const percent = pkg.deposit_percent ?? USUAL_DEPOSIT_PERCENT;
    const takesDeposit = pkg.offering_type === 'appointment' &&
        pkg.booking_deposit === true &&
        Number.isInteger(percent) &&
        percent > 0 &&
        percent < 100 &&
        Number.isInteger(totalMinor) &&
        totalMinor >= 2;
    if (!takesDeposit)
        return { nowMinor: totalMinor, laterMinor: 0 };
    const split = splitDepositBalance(totalMinor, percent);
    return { nowMinor: split.depositMinor, laterMinor: split.balanceMinor };
}
/** The payment-due label for the rest of a booking, in the client's language (as quotes say "Balance"). */
export function bookingBalanceLabel(language, packageName) {
    const name = packageName.trim();
    const word = language === 'he' ? 'יתרה' : 'Balance';
    return name ? `${word}: ${name}` : word;
}
