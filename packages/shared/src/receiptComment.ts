import type { Language } from './i18n/languages.js';
import type { StudioWords } from './config/studio-words.js';
import { withStudioWords } from './config/studio-words.js';
import { localeFor } from './format.js';
import { STUDIO_TIME_ZONE } from './studioTime.js';

/**
 * The comment on a receipt (owner, 29 Dec 2026: "prefilled editable also for old docs, for sure for
 * new shoots"): what was paid for and the day the money came in, in the receipt's language. One rule
 * for every receipt: money recorded here, payments from an imported sheet, and card payments. The
 * studio can change it until the receipt is made.
 */

/** The longest comment kept (the database checks the same). */
export const RECEIPT_COMMENT_MAX = 200;

/** How this studio works, for when nothing more is known about a payment. */
export type ReceiptWork = 'project' | 'appointment' | 'classes';

export interface ReceiptCommentFacts {
  /** The package, class or product it was for. */
  offeringName?: string | null;
  /** The payment's own name on a project ("Deposit", "Balance"). */
  label?: string | null;
  /** What the studio typed when recording it ("Album"), when nothing above says (typedWhatFor). */
  typed?: string | null;
  /** What the studio's sheet calls it, as written there ("Family", "Bat Mitzvah"). */
  sheetKind?: string | null;
  /** The day the money came in: YYYY-MM-DD, or a full time. */
  paidOn: string | null | undefined;
}

const TEXTS: Record<Language, { comment: string; noDate: string; work: Record<ReceiptWork, string> }> = {
  en: {
    comment: 'Payment for {what}, received {date}',
    noDate: 'Payment for {what}',
    work: { project: '%a_project%', appointment: '%a_appointment%', classes: 'classes' },
  },
  he: {
    comment: 'תשלום עבור {what}, התקבל בתאריך {date}',
    noDate: 'תשלום עבור {what}',
    work: { project: '%project%', appointment: '%appointment%', classes: 'שיעורים' },
  },
};

/** Pure: the day in words for the comment: "12 July 2026", "12.7.2026". */
function dayText(iso: string | null | undefined, language: Language): string | null {
  if (!iso) return null;
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(localeFor(language), {
    day: 'numeric',
    month: language === 'he' ? 'numeric' : 'long',
    year: 'numeric',
    timeZone: STUDIO_TIME_ZONE,
  }).format(date);
}

const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/** Pure: what the payment was for, from what is known; never a guess. */
export function receiptWhatFor(
  facts: Omit<ReceiptCommentFacts, 'paidOn'>,
  studio: { words: StudioWords; work: ReceiptWork },
  language: Language,
): string {
  const known = [clean(facts.offeringName), clean(facts.label)].filter(Boolean).join(': ') || clean(facts.typed);
  if (known) return known;
  const word = withStudioWords(TEXTS[language].work[studio.work], studio.words, language);
  const sheetKind = clean(facts.sheetKind);
  return sheetKind ? `${word} (${sheetKind})` : word;
}

/** Pure: a comment from what it was for and the day. */
export function receiptCommentFor(what: string, paidOn: string | null | undefined, language: Language): string {
  const date = dayText(paidOn, language);
  const text = (date ? TEXTS[language].comment : TEXTS[language].noDate).replace('{date}', date ?? '');
  const room = RECEIPT_COMMENT_MAX - text.replace('{what}', '').length;
  return text.replace('{what}', () => clean(what).slice(0, room).trim());
}

/** Pure: the comment a payment starts with. */
export function receiptComment(
  facts: ReceiptCommentFacts,
  studio: { words: StudioWords; work: ReceiptWork },
  language: Language,
): string {
  return receiptCommentFor(receiptWhatFor(facts, studio, language), facts.paidOn, language);
}

/** Pure: the work word for a studio's ways of working (Settings > How you work). */
export function receiptWorkOf(modes: { projects: boolean; appointments: boolean; classes: boolean }): ReceiptWork {
  if (modes.projects) return 'project';
  return modes.appointments ? 'appointment' : 'classes';
}

/** Texts OpalSwift itself wrote on a payment ("Balance — manual cash"), and any code: never on a receipt. */
const OUR_OWN_WORDS = /\bmanual[ _](cash|bank|bit|paypal|other|card)|^rest of |\bpending\b|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i;

/** Pure: what the studio typed on a payment, or null when the text is OpalSwift's own. */
export function typedWhatFor(description: string | null | undefined): string | null {
  // "Balance — manual cash": the words before the dash are what it was for.
  const text = clean(description).replace(/\s*[—:-]\s*manual[ _].*$/i, '');
  return text && !OUR_OWN_WORDS.test(text) ? text : null;
}

/** Pure: "2026-11" as the month in words, for a monthly payment. */
export function receiptMonth(period: string | null | undefined, language: Language): string | null {
  if (!/^\d{4}-\d{2}$/.test(period ?? '')) return null;
  return new Intl.DateTimeFormat(localeFor(language), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${period}-01T12:00:00Z`));
}

/** Sheet columns that say what the work was, by their own heading. */
const KIND_HEADINGS =
  /^((type|kind) of (job|shoot|work|service|class|session|lesson|project|event|treatment)|(job|shoot|work|service|class|session|lesson|project|event|treatment) (type|kind)|service|סוג ה?(עבודה|צילום|צילומים|שירות|שיעור|חוג|אירוע|פרויקט|טיפול)|שירות)$/i;

/** Pure: what the studio's sheet calls the work, from a column that is headed so. Null when no column says. */
export function sheetKindOf(extra: unknown): string | null {
  if (!Array.isArray(extra)) return null;
  for (const cell of extra as Array<{ label?: unknown; value?: unknown }>) {
    if (typeof cell?.label !== 'string' || typeof cell.value !== 'string') continue;
    const value = clean(cell.value);
    if (KIND_HEADINGS.test(clean(cell.label)) && value && value.length <= 60) return value;
  }
  return null;
}
