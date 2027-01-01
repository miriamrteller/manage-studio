import { type SetupRowId } from './setupChecklist.js';
/** In the order they go when two are due (studioTipsInOrder): one email a day at most. */
export declare const STUDIO_TIPS: readonly ["excel_import", "lead_forms", "setup_left", "card_payments"];
export type StudioTip = (typeof STUDIO_TIPS)[number];
export declare function isStudioTip(value: unknown): value is StudioTip;
/**
 * When an email goes: this many days after the studio joined (Card payments: after its first payment
 * for a plan), from this hour (Israel time).
 */
export interface StudioEmailSetting {
    enabled: boolean;
    days: number;
    hour: number;
}
export declare const STUDIO_EMAIL_DEFAULTS: Record<StudioTip, StudioEmailSetting>;
/** The same limits as the checks on platform_studio_emails. */
export declare const STUDIO_EMAIL_LIMITS: {
    readonly maxDays: 60;
    readonly minHour: 7;
    readonly maxHour: 20;
};
/**
 * Studios that were already open when the emails started (owner, 29 Dec 2026) get them on these
 * days instead: one email a week, starting with Lead forms. Card payments started on its day, so no
 * studio gets it earlier.
 */
export declare const OPEN_STUDIOS_JOINED_BEFORE = "2027-01-01";
export declare const OPEN_STUDIOS_DAYS: Record<StudioTip, string>;
/** Pure: the order one studio gets the emails in when several are due: the ones its answer brings forward go first. */
export declare function studioTipsInOrder(first: string | null): StudioTip[];
/** What the owner saved (platform_studio_emails) over the defaults. */
export declare function studioEmailSettings(rows: ReadonlyArray<{
    tip: string;
    enabled: boolean;
    send_days: number;
    send_hour: number;
}>): Record<StudioTip, StudioEmailSetting>;
/** One studio as studio_email_facts() gives it. */
export interface StudioEmailFacts {
    tenant_id: string;
    name: string;
    subdomain: string | null;
    custom_domain: string | null;
    joined_at: string;
    admin_email: string | null;
    admin_name: string | null;
    language: string | null;
    tips_on: boolean;
    is_open: boolean;
    shared_lead: boolean;
    /** The emails it already got, and when. */
    sent: Record<string, string>;
    /** Of those, the ones that may not have arrived, and how each ended. */
    not_delivered: Record<string, string>;
    /** What the setup guide ticks itself from, and what the studio chose in it. */
    setup: StudioSetupRow;
}
/** private.studio_setup_facts(), as the database gives it. */
export interface StudioSetupRow {
    skin: string | null;
    payment_flow: string | null;
    teaches_classes: boolean | null;
    client_booking: boolean | null;
    first: string | null;
    skipped: string[];
    has_logo: boolean;
    clients: number;
    money_imports: number;
    levels: number;
    seasons: number;
    offerings: number;
    enrolments: number;
    leads: number;
    quotes: number;
    legal_published: boolean;
    online_payments: boolean;
    /** The studio wrote how clients pay it. */
    pay_words: boolean;
    payments_connected: boolean;
    /** Card payments through Takbull are asked for, on the way or on. */
    cards_asked: boolean;
    /** When its first payment for an OpalSwift plan went through. */
    plan_first_paid_at: string | null;
}
/** The setup guide's steps still to do, exactly as the studio sees them, with their wording's name. */
export declare function setupStepsLeft(setup: StudioSetupRow): Array<{
    id: SetupRowId;
    key: string;
}>;
/**
 * sent         it got the email (day: when)
 * bounced      the address takes no email
 * unsure       no answer came from the email service, so it may not have arrived
 * off          the owner switched this email off
 * studio_off   the studio switched tips off
 * no_admin     nobody to send it to
 * not_open     the studio's trial or plan ended
 * already_done it already does what the email shows
 * late         its day passed over a week ago
 * not_paying   it goes once the studio pays for a plan (Card payments)
 * waiting      it goes on `day`
 * due          it goes now
 */
export type StudioEmailState = {
    state: 'off' | 'studio_off' | 'no_admin' | 'not_open' | 'already_done' | 'late' | 'not_paying';
} | {
    state: 'sent' | 'bounced' | 'unsure' | 'waiting' | 'due';
    day: string;
};
/** Pure: the next day an email may go, from this one on (never Shabbat or a holiday). */
export declare function nextStudioEmailDay(day: string): string;
/** Pure: where one studio stands with one email at this moment. */
export declare function studioEmailState(tip: StudioTip, setting: StudioEmailSetting, studio: StudioEmailFacts, now: Date): StudioEmailState;
//# sourceMappingURL=studioTips.d.ts.map