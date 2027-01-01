/**
 * The studio's own automatic emails (owner, 22 Dec 2026: "add her own automatic emails").
 *
 * A studio writes an email once and picks when it goes: a number of days before or after
 * something OpalSwift already knows (someone enrols, their first class, a trial class, a
 * birthday, their last class or booking, an appointment or project), or on the day itself. Every
 * morning the run-auto-emails job finds who it is due for and sends it once to each of them.
 *
 * Rules kept here once, for the app (the Add window) and the Edge Function (via email-dist):
 * - which events a studio can pick (only what it does: classes, appointments, projects),
 * - the starting points (all words filled in, English and Hebrew),
 * - which day an event must fall on for the email to go today, and the catch-up after Shabbat
 *   and holidays (nothing is sent on them; it goes the next working day),
 * - the email itself: the studio's subject, message and sign-off, with the greeting, who it is
 *   for, the class or booking line and (for news and offers) the advertising rules locked.
 *
 * Pure and dependency-free.
 */
import {
  cleanEmailText,
  emailWordsHtml,
  EMAIL_MESSAGE_MAX,
  EMAIL_SIGNOFF_MAX,
  type EmailWords,
} from './emailTexts.js';
import { emailColour, emailPageShell, escapeHtml, joinChildNames, type BuiltEmail } from './leadShare.js';
import { isSkippedHolidayIsoDate } from './lib/holidays.js';
import { addStudioDays, studioDate } from './studioTime.js';
import { pickText, type Language } from './i18n/languages.js';
import { copy } from './i18n/copy.js';
import { formatCalendarDay, formatCurrency } from './format.js';

/** What an automatic email can follow. */
export const AUTO_EMAIL_EVENTS = [
  'enrolled',
  'first_class',
  'trial_class',
  'birthday',
  'last_visit',
  'booking',
  'first_booking',
  'anniversary',
] as const;
export type AutoEmailEvent = (typeof AUTO_EMAIL_EVENTS)[number];

/** Days before the event, days after it, or on the day itself (days = 0). */
export const AUTO_EMAIL_DIRECTIONS = ['before', 'after', 'on'] as const;
export type AutoEmailDirection = (typeof AUTO_EMAIL_DIRECTIONS)[number];

/**
 * About their class or booking (sent to everyone it applies to), or news and offers (only to people who agreed).
 * [[LAWYER: confirm]] Which kind each email is, and the advertising rules for news and offers
 * (docs/legal/AWAITING-LAWYER-REVIEW.md row 60).
 */
export const AUTO_EMAIL_KINDS = ['service', 'marketing'] as const;
export type AutoEmailKind = (typeof AUTO_EMAIL_KINDS)[number];

/** "How do clients work with you?" (Settings › Business). */
export interface AutoEmailModes {
  classes: boolean;
  projects: boolean;
  appointments: boolean;
}

/** Longest gap a studio can set, and how many own emails a studio can have. */
export const AUTO_EMAIL_MAX_DAYS = 365;
export const AUTO_EMAIL_MAX_PER_STUDIO = 30;
export const AUTO_EMAIL_NAME_MAX = 80;
export const AUTO_EMAIL_SUBJECT_MAX = 150;

interface EventRule {
  directions: readonly AutoEmailDirection[];
  /** Shown only to studios that do this. */
  shownFor: (m: AutoEmailModes) => boolean;
  /** A class, service or package can narrow it ("For"). */
  narrows: boolean;
}

export const AUTO_EMAIL_EVENT_RULES: Readonly<Record<AutoEmailEvent, EventRule>> = {
  // An enrolment is made (any status that holds a place).
  enrolled: { directions: ['after', 'on'], shownFor: (m) => m.classes, narrows: true },
  // The first time the class meets on or after the enrolment (holidays and closed days left out).
  first_class: { directions: ['before', 'after', 'on'], shownFor: (m) => m.classes, narrows: true },
  // A free trial the studio sent (lead_trials).
  trial_class: { directions: ['before', 'after', 'on'], shownFor: (m) => m.classes, narrows: true },
  // A birthday (date of birth on their details): current pupils in a class studio, every client
  // anywhere else (owner, 29 Dec 2026). See autoEmailBirthdayForPupils.
  birthday: { directions: ['before', 'on'], shownFor: () => true, narrows: true },
  // Their enrolment ended, or their last appointment or project, with nothing booked since.
  last_visit: { directions: ['after'], shownFor: () => true, narrows: true },
  // An appointment or project date.
  booking: { directions: ['before', 'after', 'on'], shownFor: (m) => m.appointments || m.projects, narrows: true },
  // A client's first appointment or project is booked (owner, 29 Dec 2026).
  first_booking: { directions: ['after', 'on'], shownFor: (m) => m.appointments || m.projects, narrows: true },
  // A year to the day after an appointment or project (owner, 29 Dec 2026). See anniversaryBookingDays.
  anniversary: { directions: ['before', 'after', 'on'], shownFor: (m) => m.appointments || m.projects, narrows: true },
};

/**
 * Who a birthday email is for: in a studio that teaches classes, its current pupils (and "For"
 * can pick one class); in any other studio, every client with a birthday saved.
 * teachesClasses is Settings › Business › Classes (tenants.teaches_classes); unknown counts as
 * classes, as it always did.
 * [[LAWYER: confirm]] A client's own birthday used for these emails (AWAITING-LAWYER-REVIEW.md L9 (7)).
 */
export function autoEmailBirthdayForPupils(teachesClasses: boolean | null | undefined): boolean {
  return teachesClasses !== false;
}

/** The events a studio can pick, in the order the list shows them. */
export function autoEmailEventsFor(modes: AutoEmailModes): AutoEmailEvent[] {
  return AUTO_EMAIL_EVENTS.filter((e) => AUTO_EMAIL_EVENT_RULES[e].shownFor(modes));
}

/** The words of one automatic email, in both languages. */
export interface AutoEmailWords {
  subject: EmailWords;
  message: EmailWords;
  signoff: EmailWords;
}

export type AutoEmailSlot = keyof AutoEmailWords;
export const AUTO_EMAIL_SLOTS: readonly AutoEmailSlot[] = ['subject', 'message', 'signoff'];

export function autoEmailSlotMax(slot: AutoEmailSlot): number {
  return slot === 'subject' ? AUTO_EMAIL_SUBJECT_MAX : slot === 'signoff' ? EMAIL_SIGNOFF_MAX : EMAIL_MESSAGE_MAX;
}

function asObject(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

/** A subject is one line. */
function cleanSubject(raw: unknown): string {
  return cleanEmailText(raw, AUTO_EMAIL_SUBJECT_MAX).replace(/\s*\n\s*/g, ' ');
}

export function emptyAutoEmailWords(): AutoEmailWords {
  return { subject: { en: '', he: '' }, message: { en: '', he: '' }, signoff: { en: '', he: '' } };
}

/** auto_emails.words as saved, cleaned. */
export function parseAutoEmailWords(raw: unknown): AutoEmailWords {
  const obj = asObject(raw);
  const words = (slot: AutoEmailSlot): EmailWords => {
    const w = asObject(obj[slot]);
    const clean = (v: unknown) => (slot === 'subject' ? cleanSubject(v) : cleanEmailText(v, autoEmailSlotMax(slot)));
    return { en: clean(w.en), he: clean(w.he) };
  };
  return { subject: words('subject'), message: words('message'), signoff: words('signoff') };
}

/** Ready to send: a subject and a message in at least one language. */
export function autoEmailWordsReady(words: AutoEmailWords): boolean {
  return Boolean((words.subject.en || words.subject.he) && (words.message.en || words.message.he));
}

/** One saved automatic email (a row of auto_emails). */
export interface AutoEmailRule {
  id: string;
  name: string;
  event: AutoEmailEvent;
  direction: AutoEmailDirection;
  days: number;
  offering_id: string | null;
  kind: AutoEmailKind;
  words: AutoEmailWords;
  enabled: boolean;
  /** When it was last switched on (or added): it never sends for a day before that. */
  enabled_since: string | null;
  /** The ready-made email it was made from (READY_MADE_AUTO_EMAILS), or null. */
  starter: AutoEmailStarterId | null;
  /** A gift in the email (news and offers only), or null. */
  gift: AutoEmailGift | null;
}

/**
 * A gift in a news-and-offers email (owner, 29 Dec 2026: "add a birthday gift - discount or
 * offer"; yes to every news-and-offers email). A discount gives each client their own code, for
 * their email only, used once; an offer is the studio's words, with no code. Both end `days`
 * after the email goes.
 * [[LAWYER: confirm]] Personal one-use codes in advertising emails (AWAITING-LAWYER-REVIEW.md L4).
 */
export type AutoEmailGift =
  | { type: 'discount'; unit: 'percent' | 'amount'; value: number; days: number }
  | { type: 'offer'; text: string; days: number };

export const AUTO_EMAIL_GIFT_DAYS = 30;
export const AUTO_EMAIL_GIFT_MAX_DAYS = 365;
export const AUTO_EMAIL_GIFT_MAX_PERCENT = 90;
export const AUTO_EMAIL_GIFT_TEXT_MAX = 200;

/** A gift goes only in news and offers: it is advertising. */
export function autoEmailGiftAllowed(kind: AutoEmailKind): boolean {
  return kind === 'marketing';
}

/** auto_emails.gift as saved, checked; null when there is none or it is broken. */
export function parseAutoEmailGift(raw: unknown): AutoEmailGift | null {
  const o = asObject(raw);
  const days = typeof o.days === 'number' && Number.isInteger(o.days) && o.days >= 1 && o.days <= AUTO_EMAIL_GIFT_MAX_DAYS ? o.days : null;
  if (days === null) return null;
  if (o.type === 'discount') {
    const unit = o.unit === 'amount' ? 'amount' : o.unit === 'percent' ? 'percent' : null;
    const value = typeof o.value === 'number' && Number.isInteger(o.value) && o.value > 0 ? o.value : null;
    if (!unit || value === null) return null;
    if (unit === 'percent' && value > AUTO_EMAIL_GIFT_MAX_PERCENT) return null;
    return { type: 'discount', unit, value, days };
  }
  if (o.type === 'offer') {
    const text = cleanEmailText(o.text, AUTO_EMAIL_GIFT_TEXT_MAX).replace(/\s*\n\s*/g, ' ');
    return text ? { type: 'offer', text, days } : null;
  }
  return null;
}

/** Letters and digits that can't be misread (no 0/O, 1/I/L). */
const GIFT_CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** A client's own gift code, e.g. "GIFT-7K2Q9M". `random` gives numbers in [0, 1). */
export function autoEmailGiftCode(random: () => number): string {
  let s = '';
  for (let i = 0; i < 6; i += 1) s += GIFT_CODE_LETTERS[Math.floor(random() * GIFT_CODE_LETTERS.length)];
  return `GIFT-${s}`;
}

/** The gift as the email shows it: what it is, the client's code (for a discount) and the last day. */
export interface AutoEmailGiftShown {
  gift: AutoEmailGift;
  code: string | null;
  /** The last day it works (YYYY-MM-DD). */
  lastDay: string;
  currency?: string | null;
  /** Where the button goes (the studio's site). */
  url?: string | null;
  /** On the birthday email the box says "Your birthday gift". */
  birthday?: boolean;
}

function giftLines(g: AutoEmailGiftShown, lang: Language) {
  const what =
    g.gift.type === 'offer'
      ? g.gift.text
      : copy(lang, 'auto_emails.gift.discount', {
          amount: g.gift.unit === 'percent' ? `${g.gift.value}%` : formatCurrency(g.gift.value, g.currency ?? undefined, lang),
        });
  return {
    title: copy(lang, g.birthday ? 'auto_emails.gift.title_birthday' : 'auto_emails.gift.title'),
    what,
    codeLabel: g.code ? copy(lang, 'auto_emails.gift.code') : null,
    until: copy(lang, 'auto_emails.gift.until', { day: formatCalendarDay(g.lastDay, lang, { month: 'long' }) }),
    button: copy(lang, 'auto_emails.gift.button'),
  };
}

function oneOf<T extends string>(list: readonly T[], value: unknown): T | null {
  return typeof value === 'string' && (list as readonly string[]).includes(value) ? (value as T) : null;
}

/** A row as read from auto_emails, or null when it can't be used. */
export function parseAutoEmailRule(raw: unknown): AutoEmailRule | null {
  const row = asObject(raw);
  const event = oneOf(AUTO_EMAIL_EVENTS, row.event);
  const direction = oneOf(AUTO_EMAIL_DIRECTIONS, row.direction);
  const kind = oneOf(AUTO_EMAIL_KINDS, row.kind);
  const days = typeof row.days === 'number' && Number.isInteger(row.days) ? row.days : NaN;
  if (typeof row.id !== 'string' || !event || !direction || !kind) return null;
  if (!(days >= 0 && days <= AUTO_EMAIL_MAX_DAYS)) return null;
  return {
    id: row.id,
    name: typeof row.name === 'string' ? row.name.trim().slice(0, AUTO_EMAIL_NAME_MAX) : '',
    event,
    direction,
    days: direction === 'on' ? 0 : days,
    offering_id: typeof row.offering_id === 'string' ? row.offering_id : null,
    kind,
    words: parseAutoEmailWords(row.words),
    enabled: row.enabled === true,
    enabled_since: typeof row.enabled_since === 'string' ? row.enabled_since : null,
    starter: oneOf(AUTO_EMAIL_STARTERS, row.starter),
    gift: kind === 'marketing' ? parseAutoEmailGift(row.gift) : null,
  };
}

/** The day the event must fall on for the email to go out on `sendDay`. */
export function eventDayFor(sendDay: string, direction: AutoEmailDirection, days: number): string {
  if (direction === 'on' || days === 0) return sendDay;
  return addStudioDays(sendDay, direction === 'before' ? days : -days);
}

/** Saturday (Shabbat) or a holiday the studio calendar skips: no automatic email goes out. */
export function isAutoEmailRestDay(isoDate: string): boolean {
  return new Date(`${isoDate}T12:00:00Z`).getUTCDay() === 6 || isSkippedHolidayIsoDate(isoDate);
}

/**
 * The send days today's run covers: today, plus the rest days just before it, whose emails
 * moved to today. On a rest day, none (they wait for the next working day).
 */
export function autoEmailSendDays(today: string): string[] {
  if (isAutoEmailRestDay(today)) return [];
  const days = [today];
  let day = addStudioDays(today, -1);
  // A holiday next to Shabbat makes the longest run (three days at Rosh Hashanah).
  for (let i = 0; i < 5 && isAutoEmailRestDay(day); i += 1) {
    days.push(day);
    day = addStudioDays(day, -1);
  }
  return days;
}

/**
 * The send days today's run covers for one email: as autoEmailSendDays, but never a day before
 * it was switched on, so a new (or switched back on) email never catches up on days it was off.
 */
export function autoEmailSendDaysFor(today: string, enabledSince: string | null): string[] {
  const days = autoEmailSendDays(today);
  if (!enabledSince) return days;
  const since = studioDate(new Date(enabledSince));
  return days.filter((d) => d >= since);
}

/**
 * The days an appointment or project must have been on for its one-year anniversary to fall on
 * `eventDay`: the same day a year earlier. 29 February's anniversary is 28 February, so in a
 * year after a leap year 28 February also takes the 29th.
 */
export function anniversaryBookingDays(eventDay: string): string[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(eventDay);
  if (!m) return [];
  const year = Number(m[1]) - 1;
  const y = String(year).padStart(4, '0');
  const days = [`${y}-${m[2]}-${m[3]}`];
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  if (leap && m[2] === '02' && m[3] === '28') days.push(`${y}-02-29`);
  return days;
}

/**
 * The event day a birthday falls on in a given year: the same month and day; 29 February is the
 * 28th in other years. Null when the date of birth isn't a date.
 */
export function birthdayIn(dateOfBirth: string, year: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateOfBirth);
  if (!m) return null;
  const month = m[2];
  let day = m[3];
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  if (month === '02' && day === '29' && !leap) day = '28';
  return `${String(year).padStart(4, '0')}-${month}-${day}`;
}

/** Unique per email, person (or enquiry) and event day: a later run never sends it twice. */
export function autoEmailKey(ruleId: string, subjectId: string, eventDay: string): string {
  return `auto:${ruleId}:${subjectId}:${eventDay}`;
}

/** The template name automatic emails are logged under (Notifications › History). */
export const AUTO_EMAIL_TEMPLATE = 'auto_email';

/**
 * Marketing subject must say it is an advertisement (Communications Law §30A). Left alone when it
 * already says so: the word first, in brackets, or last after a dash or the like. Inside a sentence ("how to write a פרסומת")
 * it is only a word, so the label is still added.
 */
export function withAdvertisementPrefix(subject: string): string {
  return /^\s*פרסומת(?!\p{L})|[([]\s*פרסומת\s*[)\]]|[|:,-]\s*פרסומת\s*$/u.test(subject) ? subject : `פרסומת: ${subject}`;
}

/**
 * The footer of every news-and-offers email: who is sending, how to reach them, and a one-click
 * unsubscribe link. The same words as Notifications › Compose.
 */
export function marketingFooterText(lang: Language, details: string, url: string): string {
  return lang === 'he'
    ? `הודעה זו נשלחה אליך כי הסכמת לקבל עדכונים מ-${details}.\nלהסרה מרשימת התפוצה: ${url}`
    : `You are receiving this because you agreed to hear from ${details}.\nUnsubscribe: ${url}`;
}

/**
 * The starting points in the Add window. Every field is filled in.
 * [[LAWYER: confirm]] Birthday, We miss you and the one-year anniversary start as news and offers
 * (AWAITING-LAWYER-REVIEW.md L4).
 */
export const AUTO_EMAIL_STARTERS = [
  'welcome',
  'trial_thanks',
  'before_first',
  'birthday',
  'miss_you',
  'first_booking',
  'anniversary',
  'blank',
] as const;
export type AutoEmailStarterId = (typeof AUTO_EMAIL_STARTERS)[number];

export interface AutoEmailStarter {
  id: AutoEmailStarterId;
  event: AutoEmailEvent;
  direction: AutoEmailDirection;
  days: number;
  kind: AutoEmailKind;
  words: AutoEmailWords;
}

function w(en: string, he: string): EmailWords {
  return { en, he };
}

/** A starting point's subject or message in each language (auto_emails.<id> in the translation files). */
function starterWords(id: AutoEmailStarterId, slot: 'subject' | 'message', studio: string): EmailWords {
  const words = (language: Language) => copy(language, `auto_emails.${id}.${slot}`, { studio });
  return w(words('en'), words('he'));
}

/** One starting point, with the studio's name in the subject. Null when the studio can't use it. */
export function autoEmailStarter(id: AutoEmailStarterId, studio: string, modes: AutoEmailModes): AutoEmailStarter | null {
  const s = studio.trim();
  const none = w('', '');
  const make = (
    event: AutoEmailEvent,
    direction: AutoEmailDirection,
    days: number,
    kind: AutoEmailKind,
    subject: EmailWords,
    message: EmailWords,
  ): AutoEmailStarter | null =>
    AUTO_EMAIL_EVENT_RULES[event].shownFor(modes)
      ? { id, event, direction, days, kind, words: { subject, message, signoff: { ...none } } }
      : null;
  switch (id) {
    case 'welcome':
      return make(
        'enrolled',
        'after',
        1,
        'service',
        starterWords('welcome', 'subject', s),
        starterWords('welcome', 'message', s),
      );
    case 'trial_thanks':
      return make(
        'trial_class',
        'after',
        1,
        'service',
        starterWords('trial_thanks', 'subject', s),
        starterWords('trial_thanks', 'message', s),
      );
    case 'before_first':
      return make(
        'first_class',
        'before',
        2,
        'service',
        starterWords('before_first', 'subject', s),
        starterWords('before_first', 'message', s),
      );
    case 'birthday':
      return make(
        'birthday',
        'on',
        0,
        'marketing',
        starterWords('birthday', 'subject', s),
        starterWords('birthday', 'message', s),
      );
    case 'miss_you':
      return make(
        'last_visit',
        'after',
        30,
        'marketing',
        starterWords('miss_you', 'subject', s),
        starterWords('miss_you', 'message', s),
      );
    case 'first_booking':
      return make(
        'first_booking',
        'after',
        1,
        'service',
        starterWords('first_booking', 'subject', s),
        starterWords('first_booking', 'message', s),
      );
    case 'anniversary':
      return make(
        'anniversary',
        'on',
        0,
        'marketing',
        starterWords('anniversary', 'subject', s),
        starterWords('anniversary', 'message', s),
      );
    case 'blank': {
      const first = autoEmailEventsFor(modes)[0] ?? 'last_visit';
      const direction: AutoEmailDirection = AUTO_EMAIL_EVENT_RULES[first].directions.includes('after') ? 'after' : 'on';
      return make(first, direction, direction === 'on' ? 0 : 1, 'service', { ...none }, { ...none });
    }
  }
}

/**
 * Ready-made emails every studio that does appointments or projects has in its list, switched
 * off, to edit and switch on (owner, 29 Dec 2026: "put them both in, switched off").
 */
export const READY_MADE_AUTO_EMAILS: readonly AutoEmailStarterId[] = ['first_booking', 'anniversary'];

/** The ready-made emails this studio can use that it has not saved yet, in order. */
export function readyMadeAutoEmailsFor(
  studio: string,
  modes: AutoEmailModes,
  saved: readonly Pick<AutoEmailRule, 'starter'>[],
): AutoEmailStarter[] {
  const have = new Set(saved.map((r) => r.starter));
  return READY_MADE_AUTO_EMAILS.filter((id) => !have.has(id))
    .map((id) => autoEmailStarter(id, studio, modes))
    .filter((x): x is AutoEmailStarter => x !== null);
}

/** The starting points this studio can use, in order. */
export function autoEmailStartersFor(studio: string, modes: AutoEmailModes): AutoEmailStarter[] {
  return AUTO_EMAIL_STARTERS.map((id) => autoEmailStarter(id, studio, modes)).filter((s): s is AutoEmailStarter => s !== null);
}

function firstName(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] ?? '';
}

export interface AutoEmailInput {
  studio: string;
  /** Who it goes to (first name used in the greeting). */
  recipientName?: string | null;
  words: AutoEmailWords;
  /** The children (or pupil) it is about, when the email goes to someone else (a parent). */
  forNames?: readonly string[] | null;
  /** The locked line about their class or booking, already worded per language. */
  about?: { en: string; he: string } | null;
  colour?: string | null;
  /** News and offers: "פרסומת" in the subject and the footer with the unsubscribe link. */
  marketing?: { details: string; unsubscribeUrl: string } | null;
  /** "Send a test to me": the subject says it is a test. */
  test?: boolean;
  /** A gift box under the message (news and offers only). */
  gift?: AutoEmailGiftShown | null;
}

/**
 * The email: English first, then Hebrew (owner, 2 Dec 2026: every automatic email), each with the
 * greeting, the studio's message, who it is for, the class or booking line, the sign-off and the
 * reply line. A language the studio left empty uses the other language's words.
 */
export function buildAutoEmail(input: AutoEmailInput): BuiltEmail {
  const colour = emailColour(input.colour);
  const kids = [...new Set((input.forNames ?? []).map((n) => n.trim()).filter(Boolean))];
  const first = firstName(input.recipientName);
  const pick = (slot: AutoEmailSlot, lang: Language) => {
    return pickText(input.words[slot], lang);
  };
  const part = (lang: Language) => {
    const he = lang === 'he';
    return {
      greeting: first ? copy(lang, 'lead_share.greeting_named', { name: first }) : copy(lang, 'lead_share.greeting'),
      message: pick('message', lang),
      forLine: kids.length ? copy(lang, 'lead_share.for_line', { who: joinChildNames(kids, he) }) : null,
      about: input.about ? input.about[lang] : null,
      signoff: pick('signoff', lang),
      reply: copy(lang, 'lead_share.reply'),
      footer: input.marketing ? marketingFooterText(lang, input.marketing.details, input.marketing.unsubscribeUrl) : null,
      subject: pick('subject', lang) || input.studio,
      gift: input.gift && input.marketing ? giftLines(input.gift, lang) : null,
    };
  };
  const giftHtml = (g: NonNullable<ReturnType<typeof part>['gift']>) =>
    `<div style="border:2px dashed ${colour};border-radius:10px;padding:14px;margin:16px 0;text-align:center">` +
    `<p style="margin:0;font-weight:bold">${escapeHtml(g.title)}</p>` +
    `<p style="margin:6px 0">${escapeHtml(g.what)}</p>` +
    (g.codeLabel && input.gift?.code
      ? `<p style="margin:6px 0 0;font-size:12px;color:#6B7280">${escapeHtml(g.codeLabel)}</p>` +
        `<p dir="ltr" style="margin:0;font-family:monospace;font-size:20px;font-weight:bold;letter-spacing:2px">${escapeHtml(input.gift.code)}</p>`
      : '') +
    `<p style="margin:6px 0;font-size:12px;color:#6B7280">${escapeHtml(g.until)}</p>` +
    (input.gift?.url
      ? `<a href="${escapeHtml(input.gift.url)}" style="display:inline-block;background:${colour};color:#fff;text-decoration:none;border-radius:8px;padding:8px 16px">${escapeHtml(g.button)}</a>`
      : '') +
    '</div>';
  const giftText = (g: NonNullable<ReturnType<typeof part>['gift']>) =>
    [g.title, g.what, g.codeLabel && input.gift?.code ? `${g.codeLabel}: ${input.gift.code}` : null, g.until]
      .filter(Boolean)
      .join('\n');
  const en = part('en');
  const he = part('he');
  const block = (p: typeof en, dir: 'ltr' | 'rtl') =>
    `<div dir="${dir}"><p>${escapeHtml(p.greeting)}</p>${emailWordsHtml(p.message)}` +
    (p.gift ? giftHtml(p.gift) : '') +
    (p.forLine ? `<p><b>${escapeHtml(p.forLine)}</b></p>` : '') +
    (p.about ? `<p style="border-inline-start:4px solid ${colour};padding-inline-start:10px"><b>${escapeHtml(p.about)}</b></p>` : '') +
    (p.signoff ? emailWordsHtml(p.signoff) : '') +
    `<p>${escapeHtml(p.reply)}</p>` +
    (p.footer
      ? `<p style="font-size:12px;color:#6B7280">${p.footer
          .split('\n')
          .map((line) => linkify(line))
          .join('<br>')}</p>`
      : '') +
    '</div>';
  const html = emailPageShell(
    'en',
    `<p dir="rtl" style="font-size:13px;color:#4B5563">${escapeHtml(HEBREW_BELOW)}</p>` +
      block(en, 'ltr') +
      '<hr style="border:none;border-top:1px solid #E5E7EB;margin:20px 0">' +
      block(he, 'rtl'),
  );
  const textPart = (p: typeof en) =>
    [p.greeting, p.message, p.gift ? giftText(p.gift) : null, p.forLine, p.about, p.signoff, p.reply, p.footer]
      .filter(Boolean)
      .join('\n\n');
  const text = `${HEBREW_BELOW}\n\n${textPart(en)}\n\n* * *\n\n${textPart(he)}\n`;
  let subject = en.subject === he.subject ? en.subject : `${en.subject} | ${he.subject}`;
  if (input.marketing) subject = withAdvertisementPrefix(subject);
  if (input.test) subject = `[Test / ניסיון] ${subject}`;
  return { subject, html, text };
}

const HEBREW_BELOW = 'עברית בהמשך ⬇';

/** Escaped text with its one https link made clickable (the unsubscribe link). */
function linkify(line: string): string {
  const m = /(https?:\/\/\S+)/.exec(line);
  if (!m) return escapeHtml(line);
  const url = m[1];
  const [before, after] = [line.slice(0, m.index), line.slice(m.index + url.length)];
  return `${escapeHtml(before)}<a href="${escapeHtml(url)}" style="color:#6B7280">${escapeHtml(url)}</a>${escapeHtml(after)}`;
}
