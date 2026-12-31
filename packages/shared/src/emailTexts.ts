/**
 * The studio's own words in the emails it sends by hand (owner, 17 Dec 2026: "all emails need
 * to be editable on send"). Only the words are editable: a message (after "Hello <name>,") and an
 * optional sign-off (under the button). Names, classes, prices, dates, buttons and links stay
 * locked and are filled in by OpalSwift, so every email looks professional and correct.
 *
 * Saved per studio in tenants.email_texts = { <email key>: { message: {en, he}, signoff: {en, he} } }
 * and used every time that email is sent. An empty language means "our standard words" (message)
 * or "no sign-off" (sign-off).
 *
 * Pure and dependency-free: used by the web app and, through email-dist, by the Edge Functions.
 */
import type { Language } from './i18n/languages.js';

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
] as const;
export type EmailTextKey = (typeof EMAIL_TEXT_KEYS)[number];

/** One piece of text in both languages. */
export interface EmailWords {
  en: string;
  he: string;
}

/** The editable parts of one email. */
export interface EmailTextSet {
  message: EmailWords;
  signoff: EmailWords;
}

export type EmailTextSlot = keyof EmailTextSet;
export const EMAIL_TEXT_SLOTS: readonly EmailTextSlot[] = ['message', 'signoff'];

/** Longest message and sign-off a studio can save, per language. */
export const EMAIL_MESSAGE_MAX = 1000;
export const EMAIL_SIGNOFF_MAX = 300;

export function emailSlotMax(slot: EmailTextSlot): number {
  return slot === 'signoff' ? EMAIL_SIGNOFF_MAX : EMAIL_MESSAGE_MAX;
}

export function emptyEmailWords(): EmailWords {
  return { en: '', he: '' };
}

export function emptyEmailTextSet(): EmailTextSet {
  return { message: emptyEmailWords(), signoff: emptyEmailWords() };
}

/** Plain text a studio typed: no control characters, Windows line ends made plain, trimmed, capped. */
export function cleanEmailText(raw: unknown, max: number = EMAIL_MESSAGE_MAX): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max)
    .trim();
}

function asObject(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

function parseWords(raw: unknown, max: number): EmailWords {
  const obj = asObject(raw);
  return { en: cleanEmailText(obj.en, max), he: cleanEmailText(obj.he, max) };
}

/** The studio's saved words for one email, from tenants.email_texts. */
export function parseEmailTexts(emailTexts: unknown, key: EmailTextKey): EmailTextSet {
  const set = asObject(asObject(emailTexts)[key]);
  return {
    message: parseWords(set.message, EMAIL_MESSAGE_MAX),
    signoff: parseWords(set.signoff, EMAIL_SIGNOFF_MAX),
  };
}

/** The studio's words for an email that goes out in one language (the client's). */
export function ownWordsFor(emailTexts: unknown, key: EmailTextKey, lang: Language): { message: string; signoff: string } {
  const set = parseEmailTexts(emailTexts, key);
  return { message: set.message[lang], signoff: set.signoff[lang] };
}

/** tenants.email_texts with one email's words replaced, keeping every other email's words. */
export function mergeEmailTexts(emailTexts: unknown, key: EmailTextKey, set: EmailTextSet): Record<string, unknown> {
  return { ...asObject(emailTexts), [key]: set };
}

/** Escaped HTML paragraphs from plain text: blank lines start a new paragraph, single line ends become <br>. */
export function emailWordsHtml(text: string): string {
  const esc = (v: string) =>
    v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  return text
    .split(/\n\s*\n/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p>${para.split('\n').map(esc).join('<br>')}</p>`)
    .join('');
}

/**
 * Something in the words worth a second look before it is saved. Never blocks, except
 * `critical` ones (an empty message), which keep the last saved words instead.
 */
export type EmailTextWarning =
  | 'empty'
  | 'link'
  | 'email'
  | 'phone'
  | 'price'
  | 'date'
  | 'greeting'
  | 'placeholder'
  | 'wrong_language'
  | 'long';

export const CRITICAL_EMAIL_TEXT_WARNINGS: readonly EmailTextWarning[] = ['empty'];

const HEBREW_RE = /[\u0590-\u05FF]/g;
const LATIN_RE = /[A-Za-z]/g;

/**
 * Pure: notes about words the studio typed for one slot in one language (owner, 17 Dec 2026:
 * "validation on save that will check this, but not prevent saving unless it's critical").
 * Flags things the email already fills in (link, price, date, greeting) because typed copies go
 * out of date or repeat, and the wrong language in a box.
 */
export function checkEmailWords(text: string, lang: Language, slot: EmailTextSlot = 'message'): EmailTextWarning[] {
  const v = text.trim();
  const out: EmailTextWarning[] = [];
  if (!v) return slot === 'message' ? ['empty'] : [];
  if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(com|co\.il|org|net|il)\b/i.test(v)) out.push('link');
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(v)) out.push('email');
  if (/(?:\+\d{1,3}[\s-]?\d[\d\s-]{6,}\d|\b0\d{1,2}[\s-]?\d{3}[\s-]?\d{4}\b)/.test(v)) out.push('phone');
  if (/[₪$€£]|\bNIS\b|ש["״]?ח|שקל/i.test(v)) out.push('price');
  if (/\b\d{1,2}[./-]\d{1,2}([./-]\d{2,4})?\b|\b\d{1,2}:\d{2}\b/.test(v)) out.push('date');
  if (slot === 'message' && /^(hello|hi|dear|hey|שלום|היי|הי|לכבוד)(?=[\s,!.]|$)/i.test(v)) out.push('greeting');
  if (/\{\{?[^}]*\}\}?|\[[A-Za-z_ ]+\]|<[a-z]/i.test(v)) out.push('placeholder');
  const hebrew = (v.match(HEBREW_RE) ?? []).length;
  const latin = (v.match(LATIN_RE) ?? []).length;
  if (lang === 'en' ? hebrew > latin && hebrew > 3 : latin > hebrew && latin > 10) out.push('wrong_language');
  if (slot === 'message' && v.length > 600) out.push('long');
  return out;
}

export function isCriticalEmailTextWarning(w: EmailTextWarning): boolean {
  return CRITICAL_EMAIL_TEXT_WARNINGS.includes(w);
}
