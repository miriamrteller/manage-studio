import type { Language } from './i18n/languages.js';
import { type BuiltEmail } from './leadShare.js';
import { type SetupRowId } from './setupChecklist.js';
import type { StudioTip } from './studioTips.js';
/** Steps for the owner's preview and test of "What's left to set up". */
export declare const EXAMPLE_STEPS_LEFT: ReadonlyArray<{
    id: SetupRowId;
    key: string;
}>;
/** One line of wording as HTML: escaped, then **bold** and [words](page). */
export declare function lineHtml(line: string, links: Record<string, string>): string;
/** The same line as plain text, with each address in brackets after its words. */
export declare function lineText(line: string, links: Record<string, string>): string;
/** The email, in one language, with this studio's own links. */
export declare function studioTipEmail(input: {
    tip: StudioTip;
    lang: Language;
    recipientName?: string | null;
    /** The studio's own address, without a trailing slash. */
    baseUrl: string;
    /** Turns these emails off for the studio in one click. */
    stopUrl: string;
    /** For "What's left to set up": the studio's own steps. */
    stepsLeft?: ReadonlyArray<{
        id: SetupRowId;
        key: string;
    }>;
}): BuiltEmail;
//# sourceMappingURL=studioTipEmail.d.ts.map