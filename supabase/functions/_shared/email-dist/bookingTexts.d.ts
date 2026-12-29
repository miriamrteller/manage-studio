/**
 * The words a package at a time shows when clients book it (owner, 29 Dec 2026: "if enhancing make
 * it enhance for everyone"): its name in each language, a line about it, one question with answers
 * to pick from, and what to have ready, said once it is booked.
 * Saved on the package (offerings.booking_texts). What the client picked is copied onto the booking
 * (engagements.booking_answer) as it read then, so changing the package never changes a booking.
 *
 * Pure and dependency-free: used by the web app and, through email-dist, by the Edge Functions.
 */
import { type Language } from './i18n/languages.js';
/** The same words in each language; a language that is left out falls back to another. */
export type LocalText = Partial<Record<Language, string>>;
export interface BookingTexts {
    name?: LocalText;
    /** A line under the name, before booking. */
    about?: LocalText;
    question?: LocalText;
    answers?: LocalText[];
    /** What to have ready: on the booked page and in the booking email. */
    prepare?: LocalText;
}
/** What the client picked, as it read when they booked (engagements.booking_answer). */
export interface BookingAnswer {
    question: LocalText;
    answer: LocalText;
}
export declare const BOOKING_TEXT_MAX = 200;
export declare const BOOKING_ANSWERS_MAX = 10;
/** The words in this language, else its fallback languages, else any language that has them. */
export declare function pickLocalText(text: LocalText | null | undefined, language: Language): string;
/** Reads offerings.booking_texts. Empty words are left out; anything else is ignored. */
export declare function parseBookingTexts(raw: unknown): BookingTexts;
/** What to save on the package: null when nothing was written. */
export declare function bookingTextsToSave(texts: BookingTexts): BookingTexts | null;
/** The package's name in the reader's language; the ordinary name when it has none of its own. */
export declare function packageNameIn(pkg: {
    name: string;
    booking_texts?: unknown;
}, language: Language): string;
/** The package's line under its name, or what to have ready, in the reader's language; '' when none. */
export declare function packageLineIn(rawTexts: unknown, key: 'about' | 'prepare', language: Language): string;
/** The question and its answers in the reader's language, or null when the package asks nothing. */
export declare function bookingQuestionIn(rawTexts: unknown, language: Language): {
    question: string;
    answers: string[];
} | null;
/** The answer the client picked (by its place in the list), ready to keep on the booking. */
export declare function bookingAnswerAt(rawTexts: unknown, index: unknown): BookingAnswer | null;
/** A kept answer in the reader's language: "What do you want to finish?" and what they picked. */
export declare function bookingAnswerIn(raw: unknown, language: Language): {
    question: string;
    answer: string;
} | null;
/** A video call link as saved: https only (http is raised to https), or null when it isn't a link. */
export declare function videoLinkToSave(typed: string): string | null;
//# sourceMappingURL=bookingTexts.d.ts.map