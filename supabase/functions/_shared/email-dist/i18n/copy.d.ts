import { type StudioWords } from '../config/studio-words.js';
import { type Language } from './languages.js';
/** The wording for a key in a language, its fallbacks, then the key itself (never blank). */
export declare function copy(language: Language, key: string, vars?: Record<string, string | number>, studioWords?: StudioWords): string;
/** A copy() bound to one language, for code that writes a whole email in it. */
export declare function copyIn(language: Language, studioWords?: StudioWords): (key: string, vars?: Record<string, string | number>) => string;
/**
 * A numbered list of wording ("1", "2", ...) in a language, in order: the first of its
 * fallback languages that has the list. Empty when none has it.
 */
export declare function copyList(language: Language, key: string): string[];
//# sourceMappingURL=copy.d.ts.map