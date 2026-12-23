import { type Language } from './languages.js';
/** The wording for a key in a language, its fallbacks, then the key itself (never blank). */
export declare function copy(language: Language, key: string, vars?: Record<string, string | number>): string;
/** A copy() bound to one language, for code that writes a whole email in it. */
export declare function copyIn(language: Language): (key: string, vars?: Record<string, string | number>) => string;
//# sourceMappingURL=copy.d.ts.map