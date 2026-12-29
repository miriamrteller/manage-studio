/**
 * What each language needs to put a studio's own word for its work (Projects, Shoots, Jobs, ...)
 * into a sentence: the words themselves and the language's grammar around them. One entry per
 * language; the rules that are the same everywhere are in config/studio-words.ts.
 */
import type { Language } from './languages.js';
export type Gender = 'm' | 'f';
/** A word in one language. `gender` only where the language's sentences follow it (Hebrew). */
export interface WordForms {
    one: string;
    many: string;
    gender?: Gender;
}
export type WordId = 'projects' | 'shoots' | 'jobs' | 'appointments' | 'sessions' | 'meetings' | 'treatments' | 'events' | 'visits' | 'cases';
/** One place in a text: which form of the word it asks for (see the tokens in config/studio-words.ts). */
export interface WordPlace {
    many: boolean;
    /** %a_project%, %A_project%, %the_project% */
    before: 'a_' | 'A_' | 'the_' | null;
    /** %project_def%: "the" is already in the letter before the word (Hebrew ל/ב/כ). */
    definite: boolean;
    /** %Project% */
    capital: boolean;
}
export interface WordGrammar {
    words: Record<WordId, WordForms>;
    /** What a client reads where the studio's own word is office talk. */
    booking: WordForms;
    /** Whether the studio is asked for a gender with its own word. */
    gendered: boolean;
    put(word: WordForms, place: WordPlace): string;
    /** "the project" as one word or phrase. */
    the(word: string): string;
    /** A first guess at an own word's other forms, for the studio to correct. */
    guess(one: string): WordForms;
}
export declare const WORD_GRAMMAR: Record<Language, WordGrammar>;
//# sourceMappingURL=studio-word-grammar.d.ts.map