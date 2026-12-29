/**
 * The studio's own word for its work: Projects, Shoots, Jobs, Appointments and so on.
 *
 * One list, in every language, for the whole product. Screens and emails never type such a word:
 * a text says %project% (or %appointment%) and this file puts the studio's word there, with the
 * right "a/an" in English and the right gender in Hebrew. `studio-words-guard.test.ts` fails when
 * a text types one of these words itself.
 *
 * A studio has up to two words, one for each way of working (Settings > How you work):
 * - project: work with a quote, a deposit and a balance
 * - appointment: a time the client picks online
 *
 * Tokens (the same with "appointment"):
 *   %project% %projects% %Project% %Projects%      the word; a capital letter for English
 *   %a_project% %A_project%                        English: "a job", "an event"
 *   %the_project% %the_projects%                   Hebrew: with ה ("הצילום")
 *   %project_def%                                  Hebrew: the definite form after ל/ב/כ ("לצילום")
 *   %project:חדש|חדשה%                              Hebrew: the form that agrees (masculine|feminine)
 *   %client_project% %client_the_project% ...      the same, with the word the studio's client reads
 */
import { z } from 'zod';
import { type WordForms, type WordId } from '../i18n/studio-word-grammar.js';
import { type Language } from '../i18n/languages.js';
export type { WordForms, WordId } from '../i18n/studio-word-grammar.js';
export type WorkKind = 'project' | 'appointment';
export declare const WORK_KINDS: readonly WorkKind[];
/** A studio's word in every language. */
export type Word = Record<Language, WordForms>;
/** The words a studio can pick, in the order the dropdown shows them. */
export declare const WORD_IDS: WordId[];
export declare const WORDS: Record<WordId, Word>;
/** The studio's choice for one way of working: a word from the list, or its own. */
export type WordChoice = {
    word: WordId;
} | {
    own: Word;
};
export type WordChoices = Partial<Record<WorkKind, WordChoice>>;
/** The choices as the set-up sends them. */
export declare const WordChoicesSchema: z.ZodObject<{
    project: z.ZodOptional<z.ZodUnion<readonly [z.ZodObject<{
        word: z.ZodEnum<{
            projects: "projects";
            shoots: "shoots";
            jobs: "jobs";
            appointments: "appointments";
            sessions: "sessions";
            meetings: "meetings";
            treatments: "treatments";
            events: "events";
            visits: "visits";
            cases: "cases";
        }>;
    }, z.core.$strip>, z.ZodObject<{
        own: z.ZodPipe<z.ZodRecord<z.ZodString, z.ZodObject<{
            one: z.ZodString;
            many: z.ZodString;
            gender: z.ZodOptional<z.ZodEnum<{
                m: "m";
                f: "f";
            }>>;
        }, z.core.$strip>>, z.ZodTransform<Word, Record<string, {
            one: string;
            many: string;
            gender?: "m" | "f" | undefined;
        }>>>;
    }, z.core.$strip>]>>;
    appointment: z.ZodOptional<z.ZodUnion<readonly [z.ZodObject<{
        word: z.ZodEnum<{
            projects: "projects";
            shoots: "shoots";
            jobs: "jobs";
            appointments: "appointments";
            sessions: "sessions";
            meetings: "meetings";
            treatments: "treatments";
            events: "events";
            visits: "visits";
            cases: "cases";
        }>;
    }, z.core.$strip>, z.ZodObject<{
        own: z.ZodPipe<z.ZodRecord<z.ZodString, z.ZodObject<{
            one: z.ZodString;
            many: z.ZodString;
            gender: z.ZodOptional<z.ZodEnum<{
                m: "m";
                f: "f";
            }>>;
        }, z.core.$strip>>, z.ZodTransform<Word, Record<string, {
            one: string;
            many: string;
            gender?: "m" | "f" | undefined;
        }>>>;
    }, z.core.$strip>]>>;
}, z.core.$strip>;
/** Reads tenants.labels.words. Anything unreadable counts as not chosen. */
export declare function parseWordChoices(raw: unknown): WordChoices;
/** The word a business type starts with, until the studio chooses. */
export declare function defaultWord(kind: WorkKind, skin: string | null | undefined): WordId;
/** The word from the list a studio uses for one way of working; null when it typed its own. */
export declare function wordIdFor(choices: WordChoices, kind: WorkKind, skin: string | null | undefined): WordId | null;
export interface StudioWords {
    project: Word;
    appointment: Word;
    client: {
        project: Word;
        appointment: Word;
    };
    /** A photography studio: its texts speak of photos and a gallery, everyone else's of files. */
    photography: boolean;
}
export declare function resolveStudioWords(choices: WordChoices, skin: string | null | undefined): StudioWords;
/** The words of a studio's row (tenants.skin and tenants.labels): what every email is written with. */
export declare function studioWordsOf(tenant: {
    skin?: unknown;
    labels?: unknown;
} | null | undefined): StudioWords;
export declare const GENERAL_WORDS: StudioWords;
/** Whether a text has a place for the studio's words (used by the guard tests and the text builders). */
export declare function hasStudioWord(text: string): boolean;
/** Puts the studio's words into a text. A text without tokens comes back as it is. */
export declare function withStudioWords(text: string, words: StudioWords, language: Language): string;
/** The same for every text inside an object or list (an email's strings, a screen's texts). */
export declare function withStudioWordsIn<T>(value: T, words: StudioWords, language: Language): T;
//# sourceMappingURL=studio-words.d.ts.map