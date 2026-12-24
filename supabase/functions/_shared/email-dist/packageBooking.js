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
import { copy } from './i18n/copy.js';
import { enrolmentFirstPayment } from './classCharge.js';
import { resolveOfferingPrice } from './pricing.js';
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
 * quotes (splitDepositBalance). A deposit of 0% or 100% means the full price now, and so does a
 * booking with no booked time: the rest is due on the booked day, so without one nothing could
 * ever be owed.
 */
export function bookingPayment(pkg, totalMinor, hasBookedTime) {
    const percent = pkg.deposit_percent ?? USUAL_DEPOSIT_PERCENT;
    const takesDeposit = hasBookedTime &&
        pkg.offering_type === 'appointment' &&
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
    return name ? copy(language, 'package_booking.balance_for', { name }) : copy(language, 'package_booking.balance');
}
/**
 * The booking's price after its discounts (automatic ones and a coupon, both kept on the
 * engagement), the same sum checkout starts from. A coupon is already in it, so it is never
 * owed again in the rest.
 */
export function bookingTotalMinor(priceMinor, discountRow) {
    const first = enrolmentFirstPayment({ classPriceMinor: priceMinor, term: null, discountRow });
    return resolveOfferingPrice({ price_minor: first.amountMinor }).totalMinor;
}
/**
 * What is still owed on a booking after its first payment: the booking's price (after discounts
 * and any coupon) less what was paid. 0 when there is no booked time, nothing was paid, or it was
 * paid in full. The one rule for a booking's rest, whether the client paid a deposit online or the
 * studio recorded part of the price (cash, Bit, a payment screenshot): the rest is always the
 * booking balance, never a month part as well (bug: a deposit recorded by hand was owed twice).
 */
export function bookingRestMinor(input) {
    const totalMinor = bookingTotalMinor(input.priceMinor, input.discountRow);
    if (!input.hasBookedTime)
        return { totalMinor, restMinor: 0 };
    if (!(input.paidMinor > 0) || input.paidMinor >= totalMinor)
        return { totalMinor, restMinor: 0 };
    return { totalMinor, restMinor: totalMinor - input.paidMinor };
}
