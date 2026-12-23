/**
 * Email wording in each language, without zod, so Edge code can read a template's
 * strings without pulling zod in (email.ts re-exports all of this).
 */
import { type Language } from './languages.js';
type Wording = Record<string, Record<string, unknown>>;
/**
 * Each language's email wording. A new language adds its three files here (the type makes
 * every language in the language list have them). A key it lacks shows in its fallback language.
 */
export declare const EMAIL_WORDING: Record<Language, {
    templates: Wording;
    formDocuments: Record<string, Wording>;
    photographer: Wording;
}>;
/** One email's strings in a language: its fallback languages' strings first, then its own on top. */
export declare function wordingFor(language: Language, pick: (wording: (typeof EMAIL_WORDING)[Language]) => Record<string, unknown> | undefined): Record<string, unknown> | undefined;
/**
 * Supported template names
 * Aligns with actual email template files in packages/shared/src/email-templates/
 */
export declare const EMAIL_TEMPLATE_NAMES: {
    readonly OTP: "otp";
    readonly MAGIC_LINK: "magic_link";
    /** New studio owner's invite (send-auth-email, action "invite"). */
    readonly STUDIO_OWNER_WELCOME: "studio_owner_welcome";
    readonly WELCOME: "welcome";
    readonly PAYMENT_REMINDER: "payment_reminder";
    readonly CLASS_CANCELLATION: "class_cancellation";
    readonly WAITING_LIST_OFFER: "waiting_list_offer";
    readonly ENROLMENT_CONFIRMATION: "enrolment_confirmation";
    readonly WAIVER_REMINDER: "waiver_reminder";
    readonly WAIVER_CANCELLED: "waiver_cancelled";
    readonly ENROLMENT_AGE_REVIEW_REQUESTED: "enrolment_age_review_requested";
    readonly ENROLMENT_AGE_REVIEW_APPROVED: "enrolment_age_review_approved";
    readonly ENROLMENT_AGE_REVIEW_DECLINED: "enrolment_age_review_declined";
    readonly ADMIN_ANNOUNCEMENT: "admin_announcement";
    readonly APPOINTMENT_CONFIRMATION: "appointment_confirmation";
    readonly APPOINTMENT_TENANT_NOTIFICATION: "appointment_tenant_notification";
    readonly QUOTE_SENT: "quote_sent";
    readonly BOOKING_CONFIRMED: "booking_confirmed";
    readonly SHOOT_REMINDER: "shoot_reminder";
    readonly SHOOT_THANK_YOU: "shoot_thank_you";
    readonly GALLERY_READY: "gallery_ready";
    readonly REVIEW_REQUEST: "review_request";
    readonly SHOOT_CANCELLED: "shoot_cancelled";
    readonly CONTRACT_SIGNED_CLIENT: "contract_signed_client";
    readonly CONTRACT_SIGNED_STUDIO: "contract_signed_studio";
};
export type EmailTemplateName = typeof EMAIL_TEMPLATE_NAMES[keyof typeof EMAIL_TEMPLATE_NAMES];
/**
 * Get email template strings for a specific template and language
 * @param language - a language from the language list (languages.ts)
 * @param templateName - Name of the template (see EMAIL_TEMPLATE_NAMES)
 * @returns Object containing all strings for that template
 * @throws Error if template or language not found
 *
 * Example:
 * const otpStrings = getEmailStrings('he', 'otp');
 * const greeting = otpStrings.greeting_hello; // "שלום,"
 */
export declare function getEmailStrings(language: Language, templateName: EmailTemplateName): Record<string, unknown>;
export {};
//# sourceMappingURL=email-wording.d.ts.map