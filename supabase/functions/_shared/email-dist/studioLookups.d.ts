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
export declare const STUDIO_LOOKUPS: readonly ["person_money", "who_owes", "income", "contact"];
export type StudioLookupKind = (typeof STUDIO_LOOKUPS)[number];
/** Lookups about one client: they need a "[person N]" from the question. */
export declare const PERSON_LOOKUPS: ReadonlySet<StudioLookupKind>;
export declare const LOOKUP_PERIODS: readonly ["this_month", "last_month"];
export type LookupPeriod = (typeof LOOKUP_PERIODS)[number];
/** What the AI chose. `person` is the number N of "[person N]", or null. */
export interface StudioLookup {
    kind: StudioLookupKind;
    person: number | null;
    period: LookupPeriod;
}
/** What each lookup is for, for the AI (English: it is told to understand any language). */
export declare const LOOKUP_DESCRIPTIONS: Record<StudioLookupKind, string>;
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
//# sourceMappingURL=studioLookups.d.ts.map