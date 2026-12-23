/**
 * WhatsApp messages sent through Meta's WhatsApp Cloud API.
 *
 * One OpalSwift WhatsApp number sends for every studio (owner, 23 Dec 2026),
 * so every message names the studio it comes from.
 *
 * Messages that start a chat must use a template approved by Meta. The
 * templates below are the single source of their wording: the submit script
 * (scripts/whatsapp-templates.mjs) sends them to Meta for approval, and the
 * edge functions fill them in at send time.
 *
 * Facts used here, from Meta's docs:
 * - Send: POST https://graph.facebook.com/<version>/<PHONE_NUMBER_ID>/messages
 *   https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started
 * - Named parameters are lowercase letters and underscores in {{ }}, each needs
 *   an example, body at most 1024 characters, sent with parameter_name.
 *   https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/utility-templates/utility-templates
 * - Language codes: Hebrew "he", English (UK) "en_GB".
 *   https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/supported-languages
 */
import type { Language } from './i18n/languages.js';
/** Graph API version used in Meta's get-started guide. */
export declare const WHATSAPP_GRAPH_VERSION = "v23.0";
export declare const WHATSAPP_GRAPH_BASE = "https://graph.facebook.com/v23.0";
/** Meta's language code for each app language. */
export declare const WHATSAPP_LANGUAGE_CODE: Record<Language, string>;
/** Most characters Meta allows in a template body. */
export declare const WHATSAPP_BODY_MAX = 1024;
export interface WhatsAppTemplate {
    /** Template name at Meta (lowercase letters, digits and underscores). */
    name: string;
    category: 'utility';
    /** Parameter names, in the order they appear. */
    params: readonly string[];
    /** Example value per parameter, required by Meta for review. */
    examples: Record<Language, Record<string, string>>;
    body: Record<Language, string>;
}
export declare const WHATSAPP_TEMPLATES: {
    readonly paymentReminder: {
        readonly name: "opalswift_payment_reminder";
        readonly category: "utility";
        readonly params: readonly ["name", "studio", "amount", "item", "link"];
        readonly examples: {
            readonly en: {
                readonly name: "Dana";
                readonly studio: "Bella Dance";
                readonly amount: "₪250";
                readonly item: "January classes";
                readonly link: "https://opalswift.com/pay/abc123";
            };
            readonly he: {
                readonly name: "דנה";
                readonly studio: "בלה דאנס";
                readonly amount: "₪250";
                readonly item: "שיעורי ינואר";
                readonly link: "https://opalswift.com/pay/abc123";
            };
        };
        readonly body: {
            readonly en: "Hello {{name}}, a reminder from {{studio}}: {{amount}} is still due for {{item}}. Pay here: {{link}}\n\nTo stop WhatsApp messages, reply STOP.";
            readonly he: "שלום {{name}}, תזכורת מ{{studio}}: נשאר לשלם {{amount}} עבור {{item}}. לתשלום: {{link}}\n\nלהפסקת הודעות בוואטסאפ, השיבו \"הסר\".";
        };
    };
    readonly classReminder: {
        readonly name: "opalswift_class_reminder";
        readonly category: "utility";
        readonly params: readonly ["name", "studio", "class_name", "time"];
        readonly examples: {
            readonly en: {
                readonly name: "Dana";
                readonly studio: "Bella Dance";
                readonly class_name: "Ballet for ages 6-8";
                readonly time: "16:30";
            };
            readonly he: {
                readonly name: "דנה";
                readonly studio: "בלה דאנס";
                readonly class_name: "בלט לגילאי 6-8";
                readonly time: "16:30";
            };
        };
        readonly body: {
            readonly en: "Hello {{name}}, a reminder from {{studio}}: {{class_name}} is today at {{time}}. See you there!\n\nTo stop WhatsApp messages, reply STOP.";
            readonly he: "שלום {{name}}, תזכורת מ{{studio}}: {{class_name}} היום בשעה {{time}}. נתראה!\n\nלהפסקת הודעות בוואטסאפ, השיבו \"הסר\".";
        };
    };
    readonly appointmentReminder: {
        readonly name: "opalswift_appointment_reminder";
        readonly category: "utility";
        readonly params: readonly ["name", "studio", "when", "link"];
        readonly examples: {
            readonly en: {
                readonly name: "Dana";
                readonly studio: "Velvet Beauty";
                readonly when: "Tuesday 6 January at 10:00";
                readonly link: "https://opalswift.com/b/abc123";
            };
            readonly he: {
                readonly name: "דנה";
                readonly studio: "ולווט ביוטי";
                readonly when: "יום שלישי 6 בינואר בשעה 10:00";
                readonly link: "https://opalswift.com/b/abc123";
            };
        };
        readonly body: {
            readonly en: "Hello {{name}}, a reminder from {{studio}}: your appointment is on {{when}}. To change or cancel: {{link}}\n\nTo stop WhatsApp messages, reply STOP.";
            readonly he: "שלום {{name}}, תזכורת מ{{studio}}: התור שלך ב{{when}}. לשינוי או ביטול: {{link}}\n\nלהפסקת הודעות בוואטסאפ, השיבו \"הסר\".";
        };
    };
    readonly receipt: {
        readonly name: "opalswift_receipt";
        readonly category: "utility";
        readonly params: readonly ["name", "studio", "amount", "link"];
        readonly examples: {
            readonly en: {
                readonly name: "Dana";
                readonly studio: "Bella Dance";
                readonly amount: "₪250";
                readonly link: "https://opalswift.com/r/abc123";
            };
            readonly he: {
                readonly name: "דנה";
                readonly studio: "בלה דאנס";
                readonly amount: "₪250";
                readonly link: "https://opalswift.com/r/abc123";
            };
        };
        readonly body: {
            readonly en: "Hello {{name}}, thank you for your payment of {{amount}} to {{studio}}. Your receipt is here: {{link}}\n\nTo stop WhatsApp messages, reply STOP.";
            readonly he: "שלום {{name}}, תודה על התשלום ל{{studio}} בסך {{amount}}. הקבלה כאן: {{link}}\n\nלהפסקת הודעות בוואטסאפ, השיבו \"הסר\".";
        };
    };
};
export type WhatsAppTemplateKey = keyof typeof WHATSAPP_TEMPLATES;
export declare function isWhatsAppTemplateKey(value: unknown): value is WhatsAppTemplateKey;
/**
 * The number in the form WhatsApp's "to" field takes: country code and number,
 * digits only (e.g. 972501234567). Local Israeli numbers (05x...) get 972.
 * Returns null when it cannot be a mobile number.
 */
export declare function whatsAppRecipient(phone: string | null | undefined): string | null;
/** Body parameter text: no new lines or tabs, no runs of spaces, trimmed. */
export declare function whatsAppParamText(value: unknown): string;
/** Missing parameters for a template send (empty values count as missing). */
export declare function missingWhatsAppParams(key: WhatsAppTemplateKey, values: Record<string, unknown>): string[];
/** The JSON body for sending a template message. */
export declare function whatsAppTemplateMessage(input: {
    to: string;
    key: WhatsAppTemplateKey;
    language: Language;
    values: Record<string, unknown>;
}): {
    messaging_product: string;
    recipient_type: string;
    to: string;
    type: string;
    template: {
        name: "opalswift_payment_reminder" | "opalswift_class_reminder" | "opalswift_appointment_reminder" | "opalswift_receipt";
        language: {
            code: string;
        };
        components: {
            type: string;
            parameters: {
                type: string;
                parameter_name: "link" | "studio" | "name" | "when" | "amount" | "item" | "class_name" | "time";
                text: string;
            }[];
        }[];
    };
};
/** The JSON body for submitting a template to Meta for approval. */
export declare function whatsAppTemplateSubmission(key: WhatsAppTemplateKey, language: Language): {
    name: "opalswift_payment_reminder" | "opalswift_class_reminder" | "opalswift_appointment_reminder" | "opalswift_receipt";
    language: string;
    category: "utility";
    parameter_format: string;
    components: {
        type: string;
        text: "Hello {{name}}, a reminder from {{studio}}: {{amount}} is still due for {{item}}. Pay here: {{link}}\n\nTo stop WhatsApp messages, reply STOP." | "שלום {{name}}, תזכורת מ{{studio}}: נשאר לשלם {{amount}} עבור {{item}}. לתשלום: {{link}}\n\nלהפסקת הודעות בוואטסאפ, השיבו \"הסר\"." | "Hello {{name}}, a reminder from {{studio}}: {{class_name}} is today at {{time}}. See you there!\n\nTo stop WhatsApp messages, reply STOP." | "שלום {{name}}, תזכורת מ{{studio}}: {{class_name}} היום בשעה {{time}}. נתראה!\n\nלהפסקת הודעות בוואטסאפ, השיבו \"הסר\"." | "Hello {{name}}, a reminder from {{studio}}: your appointment is on {{when}}. To change or cancel: {{link}}\n\nTo stop WhatsApp messages, reply STOP." | "שלום {{name}}, תזכורת מ{{studio}}: התור שלך ב{{when}}. לשינוי או ביטול: {{link}}\n\nלהפסקת הודעות בוואטסאפ, השיבו \"הסר\"." | "Hello {{name}}, thank you for your payment of {{amount}} to {{studio}}. Your receipt is here: {{link}}\n\nTo stop WhatsApp messages, reply STOP." | "שלום {{name}}, תודה על התשלום ל{{studio}} בסך {{amount}}. הקבלה כאן: {{link}}\n\nלהפסקת הודעות בוואטסאפ, השיבו \"הסר\".";
        example: {
            body_text_named_params: {
                param_name: "link" | "studio" | "name" | "when" | "amount" | "item" | "class_name" | "time";
                example: "Dana" | "Bella Dance" | "דנה" | "בלה דאנס" | "Velvet Beauty" | "ולווט ביוטי";
            }[];
        };
    }[];
};
//# sourceMappingURL=whatsapp.d.ts.map