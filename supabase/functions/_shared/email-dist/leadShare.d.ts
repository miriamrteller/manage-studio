/**
 * Content for sharing a studio's enquiry form (docs/plans/LEADS.md, 2c).
 *
 * Used by the web app (Get leads panel) and by the send-lead-form-link Edge
 * Function (via the email-dist bundle), so the emails are built on the server
 * from fixed templates: an admin never sends free text through the platform.
 * Pure and dependency-free.
 */
export type ShareLang = 'en' | 'he';
export declare const WEBSITE_PLATFORMS: readonly ["wix", "wordpress", "squarespace", "google_sites"];
export type WebsitePlatform = (typeof WEBSITE_PLATFORMS)[number];
export declare const WEBSITE_PLATFORM_NAMES: Record<WebsitePlatform, string>;
/** 3–4 steps per website builder for pasting the embed code. */
export declare const WEBSITE_STEPS: Record<ShareLang, Record<WebsitePlatform, string[]>>;
export declare function escapeHtml(value: string): string;
/** The iframe a studio pastes into its own site (form on the studio's OpalSwift host). */
export declare function embedIframe(formOrigin: string, title: string): string;
export interface BuiltEmail {
    subject: string;
    html: string;
    text: string;
}
/**
 * "<Studio> sent you its enquiry form": the link only. No marketing content,
 * and no consent is implied by receiving it.
 */
export declare function formLinkEmail(input: {
    studio: string;
    recipientName?: string | null;
    formUrl: string;
    lang: ShareLang;
    colour?: string | null;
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
 * send a quote. Fixed text; the admin supplies only the recipient and a first name.
 */
export declare function studioLinkEmail(input: {
    studio: string;
    recipientName?: string | null;
    url: string;
    kind: StudioLinkKind;
    /** Kept for callers; every email is English first, then Hebrew (owner, 2 Dec 2026). */
    lang: ShareLang;
    colour?: string | null;
    /** The classes the studio chose for them (class link only); named in the email. */
    classNames?: readonly string[] | null;
    /**
     * Class link only: the studio's own words in place of our standard paragraph (owner,
     * 17 Dec 2026). Greeting, the classes it picked, button and link stay automatic around them.
     */
    text?: Partial<EnrolText> | null;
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
/** Longest wording a studio can save for the enrol reminder, per language. */
export declare const ENROL_TEXT_MAX = 1000;
/** The studio's own words for the enrol reminder (the paragraph after "Hello <name>,"). */
export interface EnrolText {
    en: string;
    he: string;
}
/** Our standard words for the enrol reminder, used when the studio has not written its own. */
export declare function enrolStandardText(studio: string): EnrolText;
/**
 * Our standard words for the class list email when the studio edits it (owner, 17 Dec 2026).
 * The classes it picked are added below in their own line, so the words don't name them.
 */
export declare function classLinkStandardText(studio: string): EnrolText;
/** Plain text a studio typed: no control characters, Windows line ends made plain, trimmed, capped. */
export declare function cleanEnrolText(raw: unknown): string;
/**
 * The studio's saved enrol reminder wording, from tenants.class_reminders.enrol_text
 * (owner, 16 Dec 2026). An empty language means "use our standard words".
 */
export declare function parseEnrolText(classReminders: unknown): EnrolText;
/** Where each email's own words are saved in tenants.class_reminders. */
export type StudioTextKey = 'enrol_text' | 'class_link_text';
/**
 * The studio's saved words for one email, from tenants.class_reminders[key]: enrol_text (enrol
 * reminder, 16 Dec 2026) or class_link_text (class list email, 17 Dec 2026). Empty = our words.
 */
export declare function parseStudioText(classReminders: unknown, key: StudioTextKey): EnrolText;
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
     * The studio's own words in place of our standard paragraph (owner, 16 Dec 2026).
     * Greeting, class line, button, link and stop line stay automatic around them.
     */
    text?: Partial<EnrolText> | null;
}): BuiltEmail;
/** "How to add <Studio>'s enquiry form to the website": the code plus steps per builder. */
export declare function websiteInstructionsEmail(input: {
    studio: string;
    formOrigin: string;
    lang: ShareLang;
}): BuiltEmail;
//# sourceMappingURL=leadShare.d.ts.map