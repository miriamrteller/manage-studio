/**
 * The "Finish setup" checklist: which rows a studio sees, which tick themselves, and which come
 * first. Pure: the app's setup guide (features/setup-guide) and OpalSwift's "What's left to set up"
 * email (studioTips.ts) gather the facts and ask this, so both always show the same steps.
 */
export type SetupRowId = 'branding' | 'import' | 'levels' | 'season' | 'classes' | 'packages' | 'offerings' | 'payments' | 'connect_payments' | 'legal' | 'leads' | 'test_enrolment' | 'first_quote';
/** What we know about the studio right now (from real data). */
export interface SetupFacts {
    hasLogo: boolean;
    /** Clients the studio has, however they got there. */
    clients: number;
    /** Payment and expense sheets brought in (not undone). */
    moneyImports: number;
    levels: number;
    seasons: number;
    /** Active classes (dance) or active packages/services (everything else). */
    offerings: number;
    enrolments: number;
    leads: number;
    quotes: number;
    /** Studio has said how customers pay (instructions written, or a card provider connected). */
    paymentsReady: boolean;
    /** The studio chose online card payment (a provider, not pay-at-the-studio). */
    onlinePayments: boolean;
    /** Online payment keys are saved. */
    paymentsConnected: boolean;
    /** Legal pages published. */
    legalPublished: boolean;
    /** Clients who have paid (a payment that went through): the "first paid client" moment. */
    paidClients: number;
}
export declare const EMPTY_FACTS: SetupFacts;
export type SetupFlavour = 'dance' | 'photographer' | 'general';
/** Wording only (the legal row's title): which rows show comes from the ticks (rowsForModes). */
export declare function setupFlavour(vertical: string | null | undefined): SetupFlavour;
export interface SetupRow {
    id: SetupRowId;
    done: boolean;
}
export declare function isRowDone(id: SetupRowId, f: SetupFacts): boolean;
/** The ticks in Settings › Business that decide which rows a studio sees. */
export interface SetupModes {
    classes: boolean;
    projects: boolean;
    appointments: boolean;
}
/**
 * Rows from the studio's ticks, not its business type (owner, 13 Nov 2026): class steps only
 * with Classes, packages and the first quote only with Projects, services with Appointments.
 */
export declare function rowsForModes(modes: SetupModes): SetupRowId[];
/**
 * "What would help you most first?" (owner, 29 Dec 2026): one optional tap at the top of the setup
 * guide. The answer (tenants.setup_first) puts its steps first; 'not_now' keeps the usual order.
 */
export declare const SETUP_FIRST: readonly ["clients", "leads", "paid", "quotes", "signups", "bookings"];
export type SetupFirst = (typeof SETUP_FIRST)[number];
export type SetupFirstAnswer = SetupFirst | 'not_now';
export declare function parseSetupFirst(value: unknown): SetupFirstAnswer | null;
/** The steps an answer is about. */
export declare function setupFirstSteps(first: SetupFirstAnswer): readonly SetupRowId[];
/** Everything the answer is about is already done. */
export declare function isFirstDone(first: SetupFirst, facts: SetupFacts): boolean;
/** The answers to offer: three for everyone and one for how the studio works, never one that's done. */
export declare function setupFirstChoices(modes: SetupModes, facts: SetupFacts): SetupFirst[];
/** The rows, from the studio's ticks only (audit N5: never from its skin), with its answer's steps first. */
export declare function buildSetupRows(facts: SetupFacts, modes: SetupModes, first?: SetupFirstAnswer | null): SetupRow[];
export interface SetupProgress {
    /** Rows that are done or skipped. */
    resolved: number;
    total: number;
    /** First row still to do: the "next step". */
    next: SetupRow | null;
    complete: boolean;
}
/** Rows that cannot be skipped: going live depends on them (legal: parents can't sign until it's confirmed). */
export declare const UNSKIPPABLE_ROWS: readonly SetupRowId[];
export declare function canSkipRow(id: SetupRowId): boolean;
/** The rows still to do: not done, and not skipped. */
export declare function openRows(rows: SetupRow[], skipped: readonly string[]): SetupRow[];
export declare function setupProgress(rows: SetupRow[], skipped: readonly string[]): SetupProgress;
/** Rough minutes per step: shown on the next-step button. */
export declare const ROW_MINUTES: Record<SetupRowId, number>;
/** Wording differs by studio: health declaration (dance), contract (photographer), form (others). */
export declare function setupRowKey(id: SetupRowId, flavour: SetupFlavour): string;
/** Where each row sends the owner. Existing pages only. */
export declare function setupRowPath(id: SetupRowId): string;
//# sourceMappingURL=setupChecklist.d.ts.map