/**
 * "Ask OpalSwift about your studio" (owner yes, 24 Dec 2026): the lookups Ask OpalSwift can
 * run on the studio's own records, and the name removal that runs in the browser before a
 * question is sent.
 *
 * How it works: the AI only picks one lookup from STUDIO_LOOKUPS. The app runs it with the
 * admin's own sign-in, using the same rules as the page it links to, and writes the answer
 * itself. No record is ever sent to the AI. What the admin types is sent, with the clients'
 * names that removeClientNames() recognises swapped for "[person 1]", "[person 2]"…
 *
 * Name removal is a best effort, not a guarantee: it catches full names, a first or last name
 * on its own, Hebrew with prefix letters (למאיה, ושמאיה) and small typos. It misses
 * nicknames, spellings far from the record, a name in the other language's letters and
 * anyone not in the records yet. The wording everywhere says so: what you type is sent,
 * your records are not.
 */
/** The lookups, in the order the AI is told about them. */
export declare const STUDIO_LOOKUPS: readonly ["person_money", "who_owes", "income", "contact", "class_register", "person_classes", "class_card", "next_booking", "booked", "missed", "person_projects", "quotes_waiting"];
export type StudioLookupKind = (typeof STUDIO_LOOKUPS)[number];
/** Lookups about one client: they need a "[person N]" from the question. */
export declare const PERSON_LOOKUPS: ReadonlySet<StudioLookupKind>;
/** Lookups about one class: they use the words that name it ("Tuesday ballet"). */
export declare const CLASS_LOOKUPS: ReadonlySet<StudioLookupKind>;
export declare const LOOKUP_PERIODS: readonly ["today", "tomorrow", "this_week", "next_week", "this_month", "last_month", "next_month"];
export type LookupPeriod = (typeof LOOKUP_PERIODS)[number];
/**
 * What the AI chose. `person` is the number N of "[person N]", or null. `about` is the words of
 * the question that name a class ("Tuesday ballet"), "" when there are none; the app matches
 * them to the studio's classes itself.
 */
export interface StudioLookup {
    kind: StudioLookupKind;
    person: number | null;
    period: LookupPeriod;
    about?: string;
}
/** What each lookup is for, for the AI (English: it is told to understand any language). */
export declare const LOOKUP_DESCRIPTIONS: Record<StudioLookupKind, string>;
/** What the studio works with (Settings › Business), to offer only the lookups that fit it. */
export interface LookupModes {
    classes: boolean;
    classCards: boolean;
    appointments: boolean;
    projects: boolean;
}
/** The lookups that fit this studio, in STUDIO_LOOKUPS order. Money lookups fit every studio. */
export declare function lookupsFor(modes: LookupModes): StudioLookupKind[];
export interface NamedPerson {
    id: string;
    name: string;
}
/** One "[person N]" in the question and the clients it could be (more than one: ask which). */
export interface PersonRef {
    n: number;
    /** The words as typed, shown back in "Which Maya did you mean?". Never sent. */
    typed: string;
    ids: string[];
}
export interface RemovedNames {
    /** The question to send, with recognised names swapped for "[person N]". */
    text: string;
    refs: PersonRef[];
}
/**
 * Swaps the clients' names the app recognises for "[person 1]", "[person 2]"… Full names
 * first (two or more words in a row), then a first or last name on its own. The same words
 * typed twice get the same number. `existing` keeps the numbers of earlier questions in the
 * chat, so "and her sister?" style follow-ups line up.
 */
export declare function removeClientNames(question: string, people: readonly NamedPerson[], existing?: readonly PersonRef[]): RemovedNames;
export interface NamedClass {
    id: string;
    name: string;
    /** 0 Sunday … 6 Saturday, null when it has no weekly day. */
    day_of_week: number | null;
}
/**
 * The studio's classes that the words name ("Tuesday ballet", "בלט של יום שלישי"): every other
 * word must match a word of the class name, and a weekday must be the class's day. No words, or
 * nothing that fits: no classes (the app then lists them all to choose from). Same typo and
 * Hebrew-prefix rules as names.
 */
export declare function matchClasses(about: string, classes: readonly NamedClass[]): string[];
/**
 * The studio calendar days (YYYY-MM-DD, both included) a period covers, in Israel time. Weeks
 * run Sunday to Saturday, as the studio's diary shows them.
 */
export declare function lookupPeriodRange(period: LookupPeriod, now?: Date): {
    startDate: string;
    endDate: string;
};
//# sourceMappingURL=studioLookups.d.ts.map