import type { StudioLookup } from './studioLookups.js';
/** The release that lets Ask OpalSwift look further than the guides (owner yes, 31 Dec 2026). */
export declare const LOOK_FURTHER_RELEASE = "ask_opalswift_looks_further";
/** Details the assistant filled in for a form it offers to open. */
export type AssistantPrefill = {
    kind: 'new_shoot';
    clientName?: string;
    clientEmail?: string;
    clientPhone?: string;
    packageName?: string;
    startsAt?: string;
    location?: string;
} | {
    kind: 'package';
    name?: string;
    price?: string;
    durationHours?: string;
};
/** no_lookup: a question about the studio's records that no lookup covers yet (filed, names removed). */
export type UnknownReason = 'missing_guide' | 'off_topic' | 'no_lookup';
export interface AssistantReply {
    answer: string;
    guideIds: string[];
    showMe: string | null;
    /** A page to open with "Show me" when no guide covers it (from the app map). */
    openPage: string | null;
    unknown: boolean;
    /** Set when unknown: whether it was filed as a missing guide or declined. */
    unknownReason: UnknownReason | null;
    prefill: AssistantPrefill | null;
    /**
     * A question about the studio's own records: which lookup to run. The app runs it and
     * writes the answer itself; `answer` is then not shown.
     */
    lookup?: StudioLookup | null;
    /**
     * Questions to offer as buttons under the answer; pressing one asks it. The example studios
     * on the website use them to list the questions they can answer.
     */
    suggestions?: string[] | null;
    /**
     * The guides didn't answer it: the app may look further, in how OpalSwift works, for this
     * question (its id, which the second step must name).
     */
    lookFurtherId?: string | null;
    /** "code": answered from how OpalSwift works (the code index), not from a guide. */
    source?: 'code' | null;
}
//# sourceMappingURL=assistantReply.d.ts.map