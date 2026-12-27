import type { Language } from './i18n/languages.js';
import { type EngagementDiscountRow } from './classCharge.js';
export type PackageBookingMode = 'book' | 'quote' | 'enquire';
export interface PackageBookingInput {
    /** offerings.quote_request: true, false, or null (not chosen). */
    quote_request?: boolean | null;
    /** offerings.online_booking (on the public list it is already false for "price on request"). */
    online_booking: boolean;
}
export declare function packageBookingMode(pkg: PackageBookingInput, studioTakesQuotes: boolean): PackageBookingMode;
/**
 * Whether the studio takes bookings at set times, so it needs booking hours and "Book for a
 * client". Appointments ticked, and either no Projects tick or packages that choose for
 * themselves (a projects studio can then sell some packages at a time).
 */
export declare function studioBooksTimes(modes: {
    appointments: boolean;
    projects: boolean;
}, packagesChoose: boolean): boolean;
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
 * quotes (splitDepositBalance). A deposit of 0% or 100% means the full price now, and so does a
 * booking with no booked time: the rest is due on the booked day, so without one nothing could
 * ever be owed.
 */
export declare function bookingPayment(pkg: BookingPaymentPackage, totalMinor: number, hasBookedTime: boolean): BookingPayment;
/** The payment-due label for the rest of a booking, in the client's language (as quotes say "Balance"). */
export declare function bookingBalanceLabel(language: Language, packageName: string): string;
/**
 * The booking's price after its discounts (automatic ones and a coupon, both kept on the
 * engagement), the same sum checkout starts from. A coupon is already in it, so it is never
 * owed again in the rest.
 */
export declare function bookingTotalMinor(priceMinor: number, discountRow: EngagementDiscountRow | null | undefined): number;
/**
 * What is still owed on a booking after its first payment: the booking's price (after discounts
 * and any coupon) less what was paid. 0 when there is no booked time, nothing was paid, or it was
 * paid in full. The one rule for a booking's rest, whether the client paid a deposit online or the
 * studio recorded part of the price (cash, Bit, a payment screenshot): the rest is always the
 * booking balance, never a month part as well (bug: a deposit recorded by hand was owed twice).
 */
export declare function bookingRestMinor(input: {
    priceMinor: number;
    discountRow: EngagementDiscountRow | null | undefined;
    hasBookedTime: boolean;
    paidMinor: number;
}): {
    totalMinor: number;
    restMinor: number;
};
//# sourceMappingURL=packageBooking.d.ts.map