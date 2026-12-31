import type { Language } from './i18n/languages.js';
import { type BuiltEmail } from './leadShare.js';
import { type OsekPaturState } from './osekPatur.js';
export declare function osekPaturEmail(input: {
    state: OsekPaturState;
    lang: Language;
    recipientName?: string | null;
    /** The studio's own address, without a trailing slash. */
    baseUrl: string;
    /** Turns this email off for the studio in one click. */
    stopUrl: string;
}): BuiltEmail;
//# sourceMappingURL=osekPaturEmail.d.ts.map