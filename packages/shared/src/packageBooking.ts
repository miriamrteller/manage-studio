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
