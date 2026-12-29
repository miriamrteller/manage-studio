import type { Language } from './i18n/languages.js';
import { type BuiltEmail } from './leadShare.js';
export declare const STUDIO_TIPS: readonly ["lead_forms"];
export type StudioTip = (typeof STUDIO_TIPS)[number];
export declare function isStudioTip(value: unknown): value is StudioTip;
/** When an email goes: this many days after the studio joined, from this hour (Israel time). */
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
 * Studios that joined too long ago for their own day get the email on this day (owner, 29 Dec
 * 2026: "next week"), whether or not a shared link already brought them a lead.
 */
export declare const OPEN_STUDIOS_DAY = "2027-01-04";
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
}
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
 * waiting      it goes on `day`
 * due          it goes now
 */
export type StudioEmailState = {
    state: 'off' | 'studio_off' | 'no_admin' | 'not_open' | 'already_done' | 'late';
} | {
    state: 'sent' | 'bounced' | 'unsure' | 'waiting' | 'due';
    day: string;
};
/** Pure: the next day an email may go, from this one on (never Shabbat or a holiday). */
export declare function nextStudioEmailDay(day: string): string;
/** Pure: where one studio stands with one email at this moment. */
export declare function studioEmailState(tip: StudioTip, setting: StudioEmailSetting, studio: StudioEmailFacts, now: Date): StudioEmailState;
/** The email, in one language, with this studio's own links. */
export declare function studioTipEmail(input: {
    tip: StudioTip;
    lang: Language;
    recipientName?: string | null;
    /** The studio's own address, without a trailing slash. */
    baseUrl: string;
    /** Turns these emails off for the studio in one click. */
    stopUrl: string;
}): BuiltEmail;
//# sourceMappingURL=studioTips.d.ts.map