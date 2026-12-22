/* @ts-self-types="./packageBooking.d.ts" */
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
