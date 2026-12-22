import type { Language } from './i18n/languages.js';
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
 * quotes (splitDepositBalance). A deposit of 0% or 100% means the full price now.
 */
export declare function bookingPayment(pkg: BookingPaymentPackage, totalMinor: number): BookingPayment;
/** The payment-due label for the rest of a booking, in the client's language (as quotes say "Balance"). */
export declare function bookingBalanceLabel(language: Language, packageName: string): string;
//# sourceMappingURL=packageBooking.d.ts.map