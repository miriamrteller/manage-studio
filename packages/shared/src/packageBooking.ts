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
import type { Language } from './i18n/languages.js';

export type PackageBookingMode = 'book' | 'quote' | 'enquire';

export interface PackageBookingInput {
  /** offerings.quote_request: true, false, or null (not chosen). */
  quote_request?: boolean | null;
  /** offerings.online_booking (on the public list it is already false for "price on request"). */
  online_booking: boolean;
}

export function packageBookingMode(pkg: PackageBookingInput, studioTakesQuotes: boolean): PackageBookingMode {
  if (studioTakesQuotes && pkg.quote_request !== false) return 'quote';
  return pkg.online_booking ? 'book' : 'enquire';
}

/**
 * Whether the studio takes bookings at set times, so it needs booking hours and "Book for a
 * client". Appointments ticked, and either no Projects tick or packages that choose for
 * themselves (a projects studio can then sell some packages at a time).
 */
export function studioBooksTimes(modes: { appointments: boolean; projects: boolean }, packagesChoose: boolean): boolean {
  return modes.appointments && (!modes.projects || packagesChoose);
}

/** The package fields that decide what a client pays when they book a time. */
export interface BookingPaymentPackage {
  /** offerings.offering_type: only bookings at a time ('appointment') take a deposit. */
  offering_type?: string | null;
  /** offerings.booking_deposit: the client pays the deposit when they book, the rest by the day. */
  booking_deposit?: boolean | null;
  /** offerings.deposit_percent (NULL = the usual percent). */
  deposit_percent?: number | null;
}

export interface BookingPayment {
  /** Paid when the client books. */
  nowMinor: number;
  /** Due on the day of the booking (0 when the full price is paid now). */
  laterMinor: number;
}

/**
 * What a client pays when they book a package at a time (owner, 22 Dec 2026, step 3): the full
 * price, or the package's deposit with the rest due on the day. The same one deposit rule as
 * quotes (splitDepositBalance). A deposit of 0% or 100% means the full price now.
 */
export function bookingPayment(pkg: BookingPaymentPackage, totalMinor: number): BookingPayment {
  const percent = pkg.deposit_percent ?? USUAL_DEPOSIT_PERCENT;
  const takesDeposit =
    pkg.offering_type === 'appointment' &&
    pkg.booking_deposit === true &&
    Number.isInteger(percent) &&
    percent > 0 &&
    percent < 100 &&
    Number.isInteger(totalMinor) &&
    totalMinor >= 2;
  if (!takesDeposit) return { nowMinor: totalMinor, laterMinor: 0 };
  const split = splitDepositBalance(totalMinor, percent);
  return { nowMinor: split.depositMinor, laterMinor: split.balanceMinor };
}

/** The payment-due label for the rest of a booking, in the client's language (as quotes say "Balance"). */
export function bookingBalanceLabel(language: Language, packageName: string): string {
  const name = packageName.trim();
  const word = language === 'he' ? 'יתרה' : 'Balance';
  return name ? `${word}: ${name}` : word;
}
