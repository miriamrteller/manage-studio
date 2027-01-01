/**
 * The studio's own automatic emails (owner, 22 Dec 2026: "add her own automatic emails").
 *
 * A studio writes an email once and picks when it goes: a number of days before or after
 * something OpalSwift already knows (someone enrols, their first class, a trial class, a
 * birthday, their last class or booking, an appointment or project), or on the day itself. Every
 * morning the run-auto-emails job finds who it is due for and sends it once to each of them.
 *
 * Rules kept here once, for the app (the Add window) and the Edge Function (via email-dist):
 * - which events a studio can pick (only what it does: classes, appointments, projects),
 * - the starting points (all words filled in, English and Hebrew),
 * - which day an event must fall on for the email to go today, and the catch-up after Shabbat
 *   and holidays (nothing is sent on them; it goes the next working day),
 * - the email itself: the studio's subject, message and sign-off, with the greeting, who it is
 *   for, the class or booking line and (for news and offers) the advertising rules locked.
 *
 * Pure and dependency-free.
 */
import { type EmailWords } from './emailTexts.js';
import { type BuiltEmail } from './leadShare.js';
import { type Language } from './i18n/languages.js';
/** What an automatic email can follow. */
export declare const AUTO_EMAIL_EVENTS: readonly ["enrolled", "first_class", "trial_class", "birthday", "last_visit", "booking", "first_booking", "anniversary"];
export type AutoEmailEvent = (typeof AUTO_EMAIL_EVENTS)[number];
/** Days before the event, days after it, or on the day itself (days = 0). */
export declare const AUTO_EMAIL_DIRECTIONS: readonly ["before", "after", "on"];
export type AutoEmailDirection = (typeof AUTO_EMAIL_DIRECTIONS)[number];
/**
 * About their class or booking (sent to everyone it applies to), or news and offers (only to people who agreed).
 * [[LAWYER: confirm]] Which kind each email is, and the advertising rules for news and offers
 * (docs/legal/AWAITING-LAWYER-REVIEW.md row 60).
 */
export declare const AUTO_EMAIL_KINDS: readonly ["service", "marketing"];
export type AutoEmailKind = (typeof AUTO_EMAIL_KINDS)[number];
/** "How do clients work with you?" (Settings › Business). */
export interface AutoEmailModes {
    classes: boolean;
    projects: boolean;
    appointments: boolean;
}
/** Longest gap a studio can set, and how many own emails a studio can have. */
export declare const AUTO_EMAIL_MAX_DAYS = 365;
export declare const AUTO_EMAIL_MAX_PER_STUDIO = 30;
export declare const AUTO_EMAIL_NAME_MAX = 80;
export declare const AUTO_EMAIL_SUBJECT_MAX = 150;
interface EventRule {
    directions: readonly AutoEmailDirection[];
    /** Shown only to studios that do this. */
    shownFor: (m: AutoEmailModes) => boolean;
    /** A class, service or package can narrow it ("For"). */
    narrows: boolean;
}
export declare const AUTO_EMAIL_EVENT_RULES: Readonly<Record<AutoEmailEvent, EventRule>>;
/**
 * Who a birthday email is for: in a studio that teaches classes, its current pupils (and "For"
 * can pick one class); in any other studio, every client with a birthday saved.
 * teachesClasses is Settings › Business › Classes (tenants.teaches_classes); unknown counts as
 * classes, as it always did.
 * [[LAWYER: confirm]] A client's own birthday used for these emails (AWAITING-LAWYER-REVIEW.md L9 (7)).
 */
export declare function autoEmailBirthdayForPupils(teachesClasses: boolean | null | undefined): boolean;
/** The events a studio can pick, in the order the list shows them. */
export declare function autoEmailEventsFor(modes: AutoEmailModes): AutoEmailEvent[];
/** The words of one automatic email, in both languages. */
export interface AutoEmailWords {
    subject: EmailWords;
    message: EmailWords;
    signoff: EmailWords;
}
export type AutoEmailSlot = keyof AutoEmailWords;
export declare const AUTO_EMAIL_SLOTS: readonly AutoEmailSlot[];
export declare function autoEmailSlotMax(slot: AutoEmailSlot): number;
export declare function emptyAutoEmailWords(): AutoEmailWords;
/** auto_emails.words as saved, cleaned. */
export declare function parseAutoEmailWords(raw: unknown): AutoEmailWords;
/** Ready to send: a subject and a message in at least one language. */
export declare function autoEmailWordsReady(words: AutoEmailWords): boolean;
/** One saved automatic email (a row of auto_emails). */
export interface AutoEmailRule {
    id: string;
    name: string;
    event: AutoEmailEvent;
    direction: AutoEmailDirection;
    days: number;
    offering_id: string | null;
    kind: AutoEmailKind;
    words: AutoEmailWords;
    enabled: boolean;
    /** When it was last switched on (or added): it never sends for a day before that. */
    enabled_since: string | null;
    /** The ready-made email it was made from (READY_MADE_AUTO_EMAILS), or null. */
    starter: AutoEmailStarterId | null;
    /** A gift in the email (news and offers only), or null. */
    gift: AutoEmailGift | null;
}
/**
 * A gift in a news-and-offers email (owner, 29 Dec 2026: "add a birthday gift - discount or
 * offer"; yes to every news-and-offers email). A discount gives each client their own code, for
 * their email only, used once; an offer is the studio's words, with no code. Both end `days`
 * after the email goes.
 * [[LAWYER: confirm]] Personal one-use codes in advertising emails (AWAITING-LAWYER-REVIEW.md L4).
 */
export type AutoEmailGift = {
    type: 'discount';
    unit: 'percent' | 'amount';
    value: number;
    days: number;
} | {
    type: 'offer';
    text: string;
    days: number;
};
export declare const AUTO_EMAIL_GIFT_DAYS = 30;
export declare const AUTO_EMAIL_GIFT_MAX_DAYS = 365;
export declare const AUTO_EMAIL_GIFT_MAX_PERCENT = 90;
export declare const AUTO_EMAIL_GIFT_TEXT_MAX = 200;
/** A gift goes only in news and offers: it is advertising. */
export declare function autoEmailGiftAllowed(kind: AutoEmailKind): boolean;
/** auto_emails.gift as saved, checked; null when there is none or it is broken. */
export declare function parseAutoEmailGift(raw: unknown): AutoEmailGift | null;
/** A client's own gift code, e.g. "GIFT-7K2Q9M". `random` gives numbers in [0, 1). */
export declare function autoEmailGiftCode(random: () => number): string;
/** The gift as the email shows it: what it is, the client's code (for a discount) and the last day. */
export interface AutoEmailGiftShown {
    gift: AutoEmailGift;
    code: string | null;
    /** The last day it works (YYYY-MM-DD). */
    lastDay: string;
    currency?: string | null;
    /** Where the button goes (the studio's site). */
    url?: string | null;
    /** On the birthday email the box says "Your birthday gift". */
    birthday?: boolean;
}
/** A row as read from auto_emails, or null when it can't be used. */
export declare function parseAutoEmailRule(raw: unknown): AutoEmailRule | null;
/** The day the event must fall on for the email to go out on `sendDay`. */
export declare function eventDayFor(sendDay: string, direction: AutoEmailDirection, days: number): string;
/** Saturday (Shabbat) or a holiday the studio calendar skips: no automatic email goes out. */
export declare function isAutoEmailRestDay(isoDate: string): boolean;
/**
 * The send days today's run covers: today, plus the rest days just before it, whose emails
 * moved to today. On a rest day, none (they wait for the next working day).
 */
export declare function autoEmailSendDays(today: string): string[];
/**
 * The send days today's run covers for one email: as autoEmailSendDays, but never a day before
 * it was switched on, so a new (or switched back on) email never catches up on days it was off.
 */
export declare function autoEmailSendDaysFor(today: string, enabledSince: string | null): string[];
/**
 * The days an appointment or project must have been on for its one-year anniversary to fall on
 * `eventDay`: the same day a year earlier. 29 February's anniversary is 28 February, so in a
 * year after a leap year 28 February also takes the 29th.
 */
export declare function anniversaryBookingDays(eventDay: string): string[];
/**
 * The event day a birthday falls on in a given year: the same month and day; 29 February is the
 * 28th in other years. Null when the date of birth isn't a date.
 */
export declare function birthdayIn(dateOfBirth: string, year: number): string | null;
/** Unique per email, person (or enquiry) and event day: a later run never sends it twice. */
export declare function autoEmailKey(ruleId: string, subjectId: string, eventDay: string): string;
/** The template name automatic emails are logged under (Notifications › History). */
export declare const AUTO_EMAIL_TEMPLATE = "auto_email";
/**
 * Marketing subject must say it is an advertisement (Communications Law §30A). Left alone when it
 * already says so: the word first, in brackets, or last after a dash or the like. Inside a sentence ("how to write a פרסומת")
 * it is only a word, so the label is still added.
 */
export declare function withAdvertisementPrefix(subject: string): string;
/**
 * The footer of every news-and-offers email: who is sending, how to reach them, and a one-click
 * unsubscribe link. The same words as Notifications › Compose.
 */
export declare function marketingFooterText(lang: Language, details: string, url: string): string;
/**
 * The starting points in the Add window. Every field is filled in.
 * [[LAWYER: confirm]] Birthday, We miss you and the one-year anniversary start as news and offers
 * (AWAITING-LAWYER-REVIEW.md L4).
 */
export declare const AUTO_EMAIL_STARTERS: readonly ["welcome", "trial_thanks", "before_first", "birthday", "miss_you", "first_booking", "anniversary", "blank"];
export type AutoEmailStarterId = (typeof AUTO_EMAIL_STARTERS)[number];
export interface AutoEmailStarter {
    id: AutoEmailStarterId;
    event: AutoEmailEvent;
    direction: AutoEmailDirection;
    days: number;
    kind: AutoEmailKind;
    words: AutoEmailWords;
}
/** One starting point, with the studio's name in the subject. Null when the studio can't use it. */
export declare function autoEmailStarter(id: AutoEmailStarterId, studio: string, modes: AutoEmailModes): AutoEmailStarter | null;
/**
 * Ready-made emails every studio that does appointments or projects has in its list, switched
 * off, to edit and switch on (owner, 29 Dec 2026: "put them both in, switched off").
 */
export declare const READY_MADE_AUTO_EMAILS: readonly AutoEmailStarterId[];
/** The ready-made emails this studio can use that it has not saved yet, in order. */
export declare function readyMadeAutoEmailsFor(studio: string, modes: AutoEmailModes, saved: readonly Pick<AutoEmailRule, 'starter'>[]): AutoEmailStarter[];
/** The starting points this studio can use, in order. */
export declare function autoEmailStartersFor(studio: string, modes: AutoEmailModes): AutoEmailStarter[];
export interface AutoEmailInput {
    studio: string;
    /** Who it goes to (first name used in the greeting). */
    recipientName?: string | null;
    words: AutoEmailWords;
    /** The children (or pupil) it is about, when the email goes to someone else (a parent). */
    forNames?: readonly string[] | null;
    /** The locked line about their class or booking, already worded per language. */
    about?: {
        en: string;
        he: string;
    } | null;
    colour?: string | null;
    /** News and offers: "פרסומת" in the subject and the footer with the unsubscribe link. */
    marketing?: {
        details: string;
        unsubscribeUrl: string;
    } | null;
    /** "Send a test to me": the subject says it is a test. */
    test?: boolean;
    /** A gift box under the message (news and offers only). */
    gift?: AutoEmailGiftShown | null;
}
/**
 * The email: English first, then Hebrew (owner, 2 Dec 2026: every automatic email), each with the
 * greeting, the studio's message, who it is for, the class or booking line, the sign-off and the
 * reply line. A language the studio left empty uses the other language's words.
 */
export declare function buildAutoEmail(input: AutoEmailInput): BuiltEmail;
export {};
//# sourceMappingURL=autoEmails.d.ts.map