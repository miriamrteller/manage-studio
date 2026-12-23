/* @ts-self-types="./whatsapp.d.ts" */
/** Graph API version used in Meta's get-started guide. */
export const WHATSAPP_GRAPH_VERSION = 'v23.0';
export const WHATSAPP_GRAPH_BASE = `https://graph.facebook.com/${WHATSAPP_GRAPH_VERSION}`;
/** Meta's language code for each app language. */
export const WHATSAPP_LANGUAGE_CODE = {
    en: 'en_GB',
    he: 'he',
};
/** Most characters Meta allows in a template body. */
export const WHATSAPP_BODY_MAX = 1024;
const STOP_LINE = {
    en: 'To stop WhatsApp messages, reply STOP.',
    he: 'להפסקת הודעות בוואטסאפ, השיבו "הסר".',
};
export const WHATSAPP_TEMPLATES = {
    paymentReminder: {
        name: 'opalswift_payment_reminder',
        category: 'utility',
        params: ['name', 'studio', 'amount', 'item', 'link'],
        examples: {
            en: { name: 'Dana', studio: 'Bella Dance', amount: '₪250', item: 'January classes', link: 'https://opalswift.com/pay/abc123' },
            he: { name: 'דנה', studio: 'בלה דאנס', amount: '₪250', item: 'שיעורי ינואר', link: 'https://opalswift.com/pay/abc123' },
        },
        body: {
            en: `Hello {{name}}, a reminder from {{studio}}: {{amount}} is still due for {{item}}. Pay here: {{link}}\n\n${STOP_LINE.en}`,
            he: `שלום {{name}}, תזכורת מ{{studio}}: נשאר לשלם {{amount}} עבור {{item}}. לתשלום: {{link}}\n\n${STOP_LINE.he}`,
        },
    },
    classReminder: {
        name: 'opalswift_class_reminder',
        category: 'utility',
        params: ['name', 'studio', 'class_name', 'time'],
        examples: {
            en: { name: 'Dana', studio: 'Bella Dance', class_name: 'Ballet for ages 6-8', time: '16:30' },
            he: { name: 'דנה', studio: 'בלה דאנס', class_name: 'בלט לגילאי 6-8', time: '16:30' },
        },
        body: {
            en: `Hello {{name}}, a reminder from {{studio}}: {{class_name}} is today at {{time}}. See you there!\n\n${STOP_LINE.en}`,
            he: `שלום {{name}}, תזכורת מ{{studio}}: {{class_name}} היום בשעה {{time}}. נתראה!\n\n${STOP_LINE.he}`,
        },
    },
    appointmentReminder: {
        name: 'opalswift_appointment_reminder',
        category: 'utility',
        params: ['name', 'studio', 'when', 'link'],
        examples: {
            en: { name: 'Dana', studio: 'Velvet Beauty', when: 'Tuesday 6 January at 10:00', link: 'https://opalswift.com/b/abc123' },
            he: { name: 'דנה', studio: 'ולווט ביוטי', when: 'יום שלישי 6 בינואר בשעה 10:00', link: 'https://opalswift.com/b/abc123' },
        },
        body: {
            en: `Hello {{name}}, a reminder from {{studio}}: your appointment is on {{when}}. To change or cancel: {{link}}\n\n${STOP_LINE.en}`,
            he: `שלום {{name}}, תזכורת מ{{studio}}: התור שלך ב{{when}}. לשינוי או ביטול: {{link}}\n\n${STOP_LINE.he}`,
        },
    },
    receipt: {
        name: 'opalswift_receipt',
        category: 'utility',
        params: ['name', 'studio', 'amount', 'link'],
        examples: {
            en: { name: 'Dana', studio: 'Bella Dance', amount: '₪250', link: 'https://opalswift.com/r/abc123' },
            he: { name: 'דנה', studio: 'בלה דאנס', amount: '₪250', link: 'https://opalswift.com/r/abc123' },
        },
        body: {
            en: `Hello {{name}}, thank you for your payment of {{amount}} to {{studio}}. Your receipt is here: {{link}}\n\n${STOP_LINE.en}`,
            he: `שלום {{name}}, תודה על התשלום ל{{studio}} בסך {{amount}}. הקבלה כאן: {{link}}\n\n${STOP_LINE.he}`,
        },
    },
};
export function isWhatsAppTemplateKey(value) {
    return typeof value === 'string' && Object.prototype.hasOwnProperty.call(WHATSAPP_TEMPLATES, value);
}
/**
 * The number in the form WhatsApp's "to" field takes: country code and number,
 * digits only (e.g. 972501234567). Local Israeli numbers (05x...) get 972.
 * Returns null when it cannot be a mobile number.
 */
export function whatsAppRecipient(phone) {
    if (!phone)
        return null;
    let digits = phone.replace(/^whatsapp:/i, '').replace(/\D/g, '');
    if (digits.startsWith('00'))
        digits = digits.slice(2);
    if (digits.startsWith('0'))
        digits = `972${digits.slice(1)}`;
    else if (!digits.startsWith('972') && digits.length === 9)
        digits = `972${digits}`;
    if (digits.length < 10 || digits.length > 15)
        return null;
    return digits;
}
/** Body parameter text: no new lines or tabs, no runs of spaces, trimmed. */
export function whatsAppParamText(value) {
    return String(value ?? '')
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/ {2,}/g, ' ')
        .trim();
}
/** Missing parameters for a template send (empty values count as missing). */
export function missingWhatsAppParams(key, values) {
    return WHATSAPP_TEMPLATES[key].params.filter((p) => whatsAppParamText(values[p]) === '');
}
/** The JSON body for sending a template message. */
export function whatsAppTemplateMessage(input) {
    const template = WHATSAPP_TEMPLATES[input.key];
    return {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: input.to,
        type: 'template',
        template: {
            name: template.name,
            language: { code: WHATSAPP_LANGUAGE_CODE[input.language] },
            components: [
                {
                    type: 'body',
                    parameters: template.params.map((p) => ({
                        type: 'text',
                        parameter_name: p,
                        text: whatsAppParamText(input.values[p]),
                    })),
                },
            ],
        },
    };
}
/** The JSON body for submitting a template to Meta for approval. */
export function whatsAppTemplateSubmission(key, language) {
    const template = WHATSAPP_TEMPLATES[key];
    return {
        name: template.name,
        language: WHATSAPP_LANGUAGE_CODE[language],
        category: template.category,
        parameter_format: 'named',
        components: [
            {
                type: 'body',
                text: template.body[language],
                example: {
                    body_text_named_params: template.params.map((p) => ({
                        param_name: p,
                        example: template.examples[language][p],
                    })),
                },
            },
        ],
    };
}
