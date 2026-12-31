/* @ts-self-types="./emailTexts.d.ts" */
/** Every email a studio sends by hand that has editable words. */
export const EMAIL_TEXT_KEYS = [
    'form_link',
    'class_link',
    'booking_link',
    'enrol_reminder',
    'enrolment_link',
    'card_link',
    'waiver_link',
    'contract_link',
    'quote',
    'payment_link',
    'shop_link',
    'photos_delivered',
    'trial_offer',
    'class_move',
    'booking_moved',
    // Automatic emails (owner, 23 Dec 2026): their words are edited in Notifications › Automatic emails.
    'most_paid_line',
    'appointment_reminder',
    'quote_nudge',
    // Automatic reminders already live (coordinator 23 Dec 2026, from the owner's "they can write
    // whatever they want"): the studio's words replace our opening; what happens to the place or
    // the money, the amount, the dates and the buttons stay locked.
    'unpaid_reminder',
    // A month's class fee still open (owner yes, 31 Dec 2026, monthlyFees.ts).
    'monthly_reminder',
    'card_renewal',
    'payment_due_reminder',
    'payment_proof_reminder',
    // Project emails (photographer-style studios); the dates, place, links and buttons stay locked.
    'shoot_reminder',
    'shoot_thank_you',
    'gallery_ready',
    'review_request',
    'booking_confirmed',
    // Class emails (tenants.class_reminders): the class, day, time, place and names stay locked.
    'class_morning',
    'no_class',
    // Confirmations: the studio's words replace "Please contact us if you have any questions.";
    // the booking, payment and form details stay locked.
    'enrolment_confirmation',
    'appointment_confirmation',
    // The automatic form reminders (5 days and 48 hours before the deadline).
    'form_reminder',
];
export const EMAIL_TEXT_SLOTS = ['message', 'signoff'];
/** Longest message and sign-off a studio can save, per language. */
export const EMAIL_MESSAGE_MAX = 1000;
export const EMAIL_SIGNOFF_MAX = 300;
export function emailSlotMax(slot) {
    return slot === 'signoff' ? EMAIL_SIGNOFF_MAX : EMAIL_MESSAGE_MAX;
}
export function emptyEmailWords() {
    return { en: '', he: '' };
}
export function emptyEmailTextSet() {
    return { message: emptyEmailWords(), signoff: emptyEmailWords() };
}
/** Plain text a studio typed: no control characters, Windows line ends made plain, trimmed, capped. */
export function cleanEmailText(raw, max = EMAIL_MESSAGE_MAX) {
    if (typeof raw !== 'string')
        return '';
    return raw
        .replace(/\r\n?/g, '\n')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, max)
        .trim();
}
function asObject(raw) {
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}
function parseWords(raw, max) {
    const obj = asObject(raw);
    return { en: cleanEmailText(obj.en, max), he: cleanEmailText(obj.he, max) };
}
/** The studio's saved words for one email, from tenants.email_texts. */
export function parseEmailTexts(emailTexts, key) {
    const set = asObject(asObject(emailTexts)[key]);
    return {
        message: parseWords(set.message, EMAIL_MESSAGE_MAX),
        signoff: parseWords(set.signoff, EMAIL_SIGNOFF_MAX),
    };
}
/** The studio's words for an email that goes out in one language (the client's). */
export function ownWordsFor(emailTexts, key, lang) {
    const set = parseEmailTexts(emailTexts, key);
    return { message: set.message[lang], signoff: set.signoff[lang] };
}
/** tenants.email_texts with one email's words replaced, keeping every other email's words. */
export function mergeEmailTexts(emailTexts, key, set) {
    return { ...asObject(emailTexts), [key]: set };
}
/** Escaped HTML paragraphs from plain text: blank lines start a new paragraph, single line ends become <br>. */
export function emailWordsHtml(text) {
    const esc = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    return text
        .split(/\n\s*\n/)
        .map((para) => para.trim())
        .filter(Boolean)
        .map((para) => `<p>${para.split('\n').map(esc).join('<br>')}</p>`)
        .join('');
}
export const CRITICAL_EMAIL_TEXT_WARNINGS = ['empty'];
const HEBREW_RE = /[\u0590-\u05FF]/g;
const LATIN_RE = /[A-Za-z]/g;
/**
 * Pure: notes about words the studio typed for one slot in one language (owner, 17 Dec 2026:
 * "validation on save that will check this, but not prevent saving unless it's critical").
 * Flags things the email already fills in (link, price, date, greeting) because typed copies go
 * out of date or repeat, and the wrong language in a box.
 */
export function checkEmailWords(text, lang, slot = 'message') {
    const v = text.trim();
    const out = [];
    if (!v)
        return slot === 'message' ? ['empty'] : [];
    if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(com|co\.il|org|net|il)\b/i.test(v))
        out.push('link');
    if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(v))
        out.push('email');
    if (/(?:\+\d{1,3}[\s-]?\d[\d\s-]{6,}\d|\b0\d{1,2}[\s-]?\d{3}[\s-]?\d{4}\b)/.test(v))
        out.push('phone');
    if (/[₪$€£]|\bNIS\b|ש["״]?ח|שקל/i.test(v))
        out.push('price');
    if (/\b\d{1,2}[./-]\d{1,2}([./-]\d{2,4})?\b|\b\d{1,2}:\d{2}\b/.test(v))
        out.push('date');
    if (slot === 'message' && /^(hello|hi|dear|hey|שלום|היי|הי|לכבוד)(?=[\s,!.]|$)/i.test(v))
        out.push('greeting');
    if (/\{\{?[^}]*\}\}?|\[[A-Za-z_ ]+\]|<[a-z]/i.test(v))
        out.push('placeholder');
    const hebrew = (v.match(HEBREW_RE) ?? []).length;
    const latin = (v.match(LATIN_RE) ?? []).length;
    if (lang === 'en' ? hebrew > latin && hebrew > 3 : latin > hebrew && latin > 10)
        out.push('wrong_language');
    if (slot === 'message' && v.length > 600)
        out.push('long');
    return out;
}
export function isCriticalEmailTextWarning(w) {
    return CRITICAL_EMAIL_TEXT_WARNINGS.includes(w);
}
