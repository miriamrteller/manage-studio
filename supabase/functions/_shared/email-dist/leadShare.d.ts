/**
 * Content for sharing a studio's enquiry form (docs/plans/LEADS.md, 2c).
 *
 * Used by the web app (Get leads panel) and by the send-lead-form-link Edge
 * Function (via the email-dist bundle), so the emails are built on the server
 * from fixed templates: an admin never sends free text through the platform.
 * Pure and dependency-free.
 */
import { type StudioWords } from './config/studio-words.js';
import { type EmailTextKey, type EmailTextSet } from './emailTexts.js';
import { type Language } from './i18n/languages.js';
export declare const WEBSITE_PLATFORMS: readonly ["wix", "wordpress", "squarespace", "google_sites"];
export type WebsitePlatform = (typeof WEBSITE_PLATFORMS)[number];
export declare const WEBSITE_PLATFORM_NAMES: Record<WebsitePlatform, string>;
/** 3–4 steps per website builder for pasting the embed code (lead_share.website_steps). */
export declare const WEBSITE_STEPS: Record<Language, Record<WebsitePlatform, string[]>>;
export declare function escapeHtml(value: string): string;
/** The iframe a studio pastes into its own site (form on the studio's OpalSwift host). */
export declare function embedIframe(formOrigin: string, title: string): string;
export interface BuiltEmail {
    subject: string;
    html: string;
    text: string;
}
declare function shell(lang: Language, body: string): string;
export declare function emailButtonHtml(href: string, label: string, colour: string): string;
/** The plain email page every built email uses (also the studio's own automatic emails). */
export declare const emailPageShell: typeof shell;
/** A studio colour for buttons and links, or OpalSwift's blue when it isn't a full #rrggbb. */
export declare function emailColour(colour: string | null | undefined): string;
/**
 * Our standard words for each email the studio can edit (owner, 17 Dec 2026). The message is the
 * paragraph after "Hello <name>,"; the sign-off is empty (none) unless the studio writes one.
 * Class list: the classes it picked are added in their own line, so the words don't name them.
 */
export declare function standardEmailWords(key: EmailTextKey, studio: string, studioWords?: StudioWords): EmailTextSet;
/**
 * "<Studio> sent you its enquiry form": the link only. No marketing content,
 * and no consent is implied by receiving it.
 */
export declare function formLinkEmail(input: {
    studio: string;
    recipientName?: string | null;
    formUrl: string;
    lang: Language;
    colour?: string | null;
    /** The studio's own message and sign-off (owner, 17 Dec 2026); greeting, button and link stay. */
    words?: Partial<EmailTextSet> | null;
}): BuiltEmail;
/** The page a lead is sent to after an enquiry: the class list or the booking page. */
export type StudioLinkKind = 'class_link' | 'booking_link';
export declare const STUDIO_LINK_PATHS: Record<StudioLinkKind, '/classes' | '/book'>;
/** At most this many classes in one class link (owner, 2 Dec 2026: choose one or more). */
export declare const MAX_LINK_CLASSES = 10;
/**
 * Pure: the class list link, to only the chosen classes when there are any
 * (`/classes?class=<id>,<id>`, which shows just those, with "See all classes").
 */
export declare function classLinkUrl(origin: string, offeringIds?: readonly string[] | null): string;
/**
 * "<Studio>: our classes" / "<Studio>: book a time": the lead's next step for class
 * studios and appointment businesses (13 Nov 2026, fewer steps), the way photographers
 * send a quote. The studio may write its own message and sign-off (17 Dec 2026); the
 * greeting, the classes it picked, the button and the link stay automatic.
 */
export declare function studioLinkEmail(input: {
    studio: string;
    recipientName?: string | null;
    url: string;
    kind: StudioLinkKind;
    /** Kept for callers; every email is English first, then Hebrew (owner, 2 Dec 2026). */
    lang: Language;
    colour?: string | null;
    /** The classes the studio chose for them (class link only); named in the email. */
    classNames?: readonly string[] | null;
    /** The studio's own message and sign-off (owner, 17 Dec 2026). */
    words?: Partial<EmailTextSet> | null;
    /** What the studio calls an appointment (studioWordsOf). */
    studioWords?: StudioWords;
}): BuiltEmail;
/** A class an enrol link can point to: its id and the term (season) it runs in. */
export interface EnrolLinkClass {
    id: string;
    season_id?: string | null;
}
/**
 * Pure: where an enrol reminder sends the family (owner, 13 Dec 2026).
 * One class with its term: straight into enrolment with that class picked
 * (`/enrol?class=<id>&term=<season id>`). Several classes: the class list showing
 * just those, each with its own Enrol button. None: the enrol page, which starts
 * with the class picker.
 */
export declare function enrolLinkUrl(origin: string, classes?: ReadonlyArray<EnrolLinkClass> | null): string;
/** The standard enrol reminder paragraph naming the child or children (owner, 16 Dec 2026). */
export declare function enrolStandardTextFor(studio: string, who: string): {
    en: string;
    he: string;
};
/** "Noa", "Noa and Tamar", "Noa, Tamar and Ella" (the joining word: lead_share.and_join). */
export declare function joinChildNames(names: readonly string[], he: boolean): string;
/**
 * "Reminder to enrol" (owner, 13 Dec 2026: a ready email that is always there to
 * send). Fixed text with the enrol link as a button; English first, then Hebrew,
 * like the other link emails. Names the classes when the studio chose some.
 */
export declare function enrolReminderEmail(input: {
    studio: string;
    recipientName?: string | null;
    url: string;
    colour?: string | null;
    classNames?: readonly string[] | null;
    /** Automatic reminders: when the class next meets, already worded per language. */
    nextClass?: {
        en: string;
        he: string;
    } | null;
    /** Automatic reminders: a one-click link that stops them (and any other news from the studio). */
    stopUrl?: string | null;
    /**
     * The studio's own message and sign-off (owner, 16 and 17 Dec 2026). Greeting, class line,
     * button, link and stop line stay automatic around them.
     */
    words?: Partial<EmailTextSet> | null;
    /** The child or children it is about (owner, 16 Dec 2026: every reminder names them). */
    childNames?: readonly string[] | null;
}): BuiltEmail;
/** "How to add <Studio>'s enquiry form to the website": the code plus steps per builder. */
export declare function websiteInstructionsEmail(input: {
    studio: string;
    formOrigin: string;
    lang: Language;
}): BuiltEmail;
/**
 * "Send a test email to me" (owner, 29 Dec 2026: "every email should have a test button"). One
 * email the studio can edit, in one language, with the words exactly as typed (saved or not), to
 * the signed-in admin only. Its subject starts with "[Test]" and a note says it is a test: the
 * client's name, details, links and buttons are added only in the real email, so nothing is made.
 */
export declare function emailTextTestEmail(input: {
    key: EmailTextKey;
    studio: string;
    recipientName?: string | null;
    words: Partial<EmailTextSet> | null;
    lang: Language;
    colour?: string | null;
    studioWords?: StudioWords;
    /** The studio's own page: the example button and link open it (owner, 29 Dec 2026). */
    exampleUrl: string;
}): BuiltEmail;
export {};
//# sourceMappingURL=leadShare.d.ts.map