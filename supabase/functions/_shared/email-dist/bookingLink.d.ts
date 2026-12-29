/**
 * A booking link made for one person: /book/<package>#name=…&email=…&code=…  The details sit after
 * the #, so they never reach a server or a log. Used by OpalSwift's own links (the set-up call from
 * a studio's home page, a founder place, "Let them book again free"); everything stays editable.
 */
export interface BookingPrefill {
    name: string;
    email: string;
    code: string;
}
export declare function readBookingPrefill(hash: string): BookingPrefill;
export declare function bookingLinkPath(offeringId: string, prefill?: Partial<BookingPrefill>): string;
/** "FREE-7K2M9Q": a code that can't be guessed from another one. */
export declare function newBookingCode(prefix: string, random: (max: number) => number, length?: number): string;
//# sourceMappingURL=bookingLink.d.ts.map