import { type Language } from './languages.js';
export type Wording = Record<string, Record<string, unknown>>;
/**
 * Each language's email wording. A new language adds its three files here (the type makes
 * every language in the language list have them). A key it lacks shows in its fallback language.
 */
export declare const EMAIL_WORDING: Record<Language, {
    templates: Wording;
    formDocuments: Record<string, Wording>;
    photographer: Wording;
}>;
/** One email's strings in a language: its fallback languages' strings first, then its own on top. */
export declare function wordingFor(language: Language, pick: (wording: (typeof EMAIL_WORDING)[Language]) => Record<string, unknown> | undefined): Record<string, unknown> | undefined;
//# sourceMappingURL=email-wording.d.ts.map