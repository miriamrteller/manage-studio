/**
 * The studio's own words in the emails it sends by hand (owner, 17 Dec 2026: "all emails need
 * to be editable on send"). Only the words are editable: a message (after "Hello <name>,") and an
 * optional sign-off (under the button). Names, classes, prices, dates, buttons and links stay
 * locked and are filled in by OpalSwift, so every email looks professional and correct.
 *
 * Saved per studio in tenants.email_texts = { <email key>: { message: {en, he}, signoff: {en, he} } }
 * and used every time that email is sent. An empty language means "our standard words" (message)
 * or "no sign-off" (sign-off).
 *
 * Pure and dependency-free: used by the web app and, through email-dist, by the Edge Functions.
 */
import type { Language } from './i18n/languages.js';
/** Every email a studio sends by hand that has editable words. */
export declare const EMAIL_TEXT_KEYS: readonly ["form_link", "class_link", "booking_link", "enrol_reminder", "enrolment_link", "card_link", "waiver_link", "contract_link", "quote", "payment_link", "shop_link", "photos_delivered", "trial_offer", "class_move", "booking_moved", "most_paid_line", "appointment_reminder", "quote_nudge", "unpaid_reminder", "monthly_reminder", "card_renewal", "payment_due_reminder", "payment_proof_reminder", "shoot_reminder", "shoot_thank_you", "gallery_ready", "review_request", "booking_confirmed", "class_morning", "no_class", "enrolment_confirmation", "appointment_confirmation", "form_reminder"];
export type EmailTextKey = (typeof EMAIL_TEXT_KEYS)[number];
/** One piece of text in both languages. */
export interface EmailWords {
    en: string;
    he: string;
}
/** The editable parts of one email. */
export interface EmailTextSet {
    message: EmailWords;
    signoff: EmailWords;
}
export type EmailTextSlot = keyof EmailTextSet;
export declare const EMAIL_TEXT_SLOTS: readonly EmailTextSlot[];
/** Longest message and sign-off a studio can save, per language. */
export declare const EMAIL_MESSAGE_MAX = 1000;
export declare const EMAIL_SIGNOFF_MAX = 300;
export declare function emailSlotMax(slot: EmailTextSlot): number;
export declare function emptyEmailWords(): EmailWords;
export declare function emptyEmailTextSet(): EmailTextSet;
/** Plain text a studio typed: no control characters, Windows line ends made plain, trimmed, capped. */
export declare function cleanEmailText(raw: unknown, max?: number): string;
/** The studio's saved words for one email, from tenants.email_texts. */
export declare function parseEmailTexts(emailTexts: unknown, key: EmailTextKey): EmailTextSet;
/** The studio's words for an email that goes out in one language (the client's). */
export declare function ownWordsFor(emailTexts: unknown, key: EmailTextKey, lang: Language): {
    message: string;
    signoff: string;
};
/** tenants.email_texts with one email's words replaced, keeping every other email's words. */
export declare function mergeEmailTexts(emailTexts: unknown, key: EmailTextKey, set: EmailTextSet): Record<string, unknown>;
/** Escaped HTML paragraphs from plain text: blank lines start a new paragraph, single line ends become <br>. */
export declare function emailWordsHtml(text: string): string;
/**
 * Something in the words worth a second look before it is saved. Never blocks, except
 * `critical` ones (an empty message), which keep the last saved words instead.
 */
export type EmailTextWarning = 'empty' | 'link' | 'email' | 'phone' | 'price' | 'date' | 'greeting' | 'placeholder' | 'wrong_language' | 'long';
export declare const CRITICAL_EMAIL_TEXT_WARNINGS: readonly EmailTextWarning[];
/**
 * Pure: notes about words the studio typed for one slot in one language (owner, 17 Dec 2026:
 * "validation on save that will check this, but not prevent saving unless it's critical").
 * Flags things the email already fills in (link, price, date, greeting) because typed copies go
 * out of date or repeat, and the wrong language in a box.
 */
export declare function checkEmailWords(text: string, lang: Language, slot?: EmailTextSlot): EmailTextWarning[];
export declare function isCriticalEmailTextWarning(w: EmailTextWarning): boolean;
//# sourceMappingURL=emailTexts.d.ts.map