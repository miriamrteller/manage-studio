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
export type UnknownReason = 'missing_guide' | 'off_topic';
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
}
//# sourceMappingURL=assistantReply.d.ts.map