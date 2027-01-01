import { type FeatureKey } from './config/feature-registry.js';
/**
 * Notifications for every kind of business (owner, 24 Dec 2026): what each studio sees in
 * Notifications (Compose, History, Automatic emails) follows how it works with clients, set
 * once here. Classes, Appointments and Projects are the ticks in Settings › Your business;
 * a feature the studio has switched off hides what needs it. Nothing is chosen by business type.
 */
export interface NotificationModes {
    classes: boolean;
    appointments: boolean;
    projects: boolean;
}
/** What a studio does, plus whether it has a feature on (useHasFeature in the app). */
export interface NotificationContext extends NotificationModes {
    has: (feature: FeatureKey) => boolean;
    /**
     * The studio has unticked Classes but still has open class enrolments, which keep billing and
     * keep getting class emails. It keeps every class setting it had (owner, 24 Dec 2026: no place
     * where something can be done today may disappear).
     */
    hasClassEnrolments?: boolean;
}
/**
 * The letters for the ways a studio works, in a fixed order: c (classes), a (appointments),
 * p (projects), e.g. "ca". "none" when nothing is ticked. Wording that names what clients book
 * picks its key by this, so a studio never reads about a way of working it doesn't use.
 */
export type WorkModesKey = 'c' | 'a' | 'p' | 'ca' | 'cp' | 'ap' | 'cap' | 'none';
export declare function workModesKey(m: NotificationModes): WorkModesKey;
/**
 * Who a message from Compose can go to. "all" is everyone with a class or booking now; "everyone"
 * is every client, past and imported too. "offering" is the people booked on one package or service.
 */
export declare const BLAST_AUDIENCES: readonly ["all", "everyone", "level", "class", "offering", "leads"];
export type BlastAudience = (typeof BLAST_AUDIENCES)[number];
/** The audiences a studio sees in Compose, in the order shown. */
export declare function blastAudiencesFor(m: NotificationModes, options?: {
    byOffering?: boolean;
    everyone?: boolean;
}): BlastAudience[];
/** The groups on Automatic emails, in the order shown. */
export declare const NOTIFICATION_GROUPS: readonly ["classes", "appointments", "projects", "payments"];
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];
/**
 * Every automatic email with a place on Automatic emails: its group and, where it needs more
 * than its group, the feature it needs. `class_emails` is the class reminders box (morning
 * reminder, no-class notice, reminders to enrol and closed dates).
 */
export declare const AUTOMATIC_EMAILS: readonly [{
    readonly key: "class_emails";
    readonly group: "classes";
}, {
    readonly key: "enrolment_confirmation";
    readonly group: "classes";
}, {
    readonly key: "unpaid_reminder";
    readonly group: "classes";
}, {
    readonly key: "monthly_reminder";
    readonly group: "classes";
}, {
    readonly key: "most_paid_line";
    readonly group: "classes";
}, {
    readonly key: "appointment_confirmation";
    readonly group: "appointments";
}, {
    readonly key: "appointment_reminder";
    readonly group: "appointments";
}, {
    readonly key: "quote_sent";
    readonly group: "projects";
}, {
    readonly key: "quote_nudge";
    readonly group: "projects";
}, {
    readonly key: "booking_confirmed";
    readonly group: "projects";
}, {
    readonly key: "shoot_reminder";
    readonly group: "projects";
}, {
    readonly key: "payment_due_reminder";
    readonly group: "projects";
}, {
    readonly key: "shoot_thank_you";
    readonly group: "projects";
}, {
    readonly key: "gallery_ready";
    readonly group: "projects";
    readonly needs: "media:gallery.gated";
}, {
    readonly key: "review_request";
    readonly group: "projects";
    readonly needs: "media:gallery.gated";
}, {
    readonly key: "card_renewal";
    readonly group: "payments";
    readonly needs: "billing:recurring.enabled";
}, {
    readonly key: "payment_proof_reminder";
    readonly group: "payments";
}, {
    readonly key: "form_reminder";
    readonly group: "payments";
    readonly needs: "people:waivers.collect";
}];
export type AutomaticEmailEntry = (typeof AUTOMATIC_EMAILS)[number];
export type AutomaticEmailId = AutomaticEmailEntry['key'];
/** Whether this studio sees an automatic email on Automatic emails. */
export declare function automaticEmailShown(key: AutomaticEmailId, c: NotificationContext): boolean;
/** The groups this studio sees, each with its emails, in the order shown. Empty groups are left out. */
export declare function automaticEmailGroupsFor(c: NotificationContext): Array<{
    group: NotificationGroup;
    keys: AutomaticEmailId[];
}>;
/** The words key (under notification_names) for a logged email. */
export declare function loggedEmailNameKey(templateName: string | null | undefined): string;
/** Every words key loggedEmailNameKey can give (the wording test checks each has EN and HE). */
export declare const LOGGED_EMAIL_NAME_KEYS: readonly string[];
//# sourceMappingURL=notifications.d.ts.map