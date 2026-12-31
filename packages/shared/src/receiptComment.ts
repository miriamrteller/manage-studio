import type { Language } from './i18n/languages.js';
import type { StudioWords } from './config/studio-words.js';
import { withStudioWords } from './config/studio-words.js';
import { RECEIPT_WORDING, type ReceiptPart, type ReceiptThing } from './i18n/receipt-wording.js';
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
  /** The quote's title, for a shoot or project that has one. */
  title?: string | null;
  /** The day of the shoot, project or appointment: YYYY-MM-DD, or a full time. */
  shootDate?: string | null;
  /** Where it is, from the project's details. */
  location?: string | null;
  /** "Notes for the client" on the quote: written for the client to read. */
  quoteNotes?: string | null;
  /** The package, class or product it was for. */
  offeringName?: string | null;
  /** The payment's own name on a project ("Deposit", "Balance"). */
  label?: string | null;
  /** What the studio typed when recording it ("Album"), when nothing above says (typedWhatFor). */
  typed?: string | null;
  /** What the studio's sheet calls it, as written there ("Family", "Bat Mitzvah"). */
  sheetKind?: string | null;
  /** What the studio's sheet says of the payment itself (sheetPayOf). */
  sheetPay?: SheetPay | null;
  /** The day the money came in: YYYY-MM-DD, or a full time. */
  paidOn: string | null | undefined;
}

/** From a sheet's "Type" column: a deposit, or an album, and nothing else that is written there. */
export interface SheetPay {
  part: ReceiptPart;
  thing: ReceiptThing | null;
}

const WORDINGS = Object.values(RECEIPT_WORDING);
const PARTS = ['deposit', 'balance'] as const;
const THINGS = Object.keys(RECEIPT_WORDING.en.things) as ReceiptThing[];

/** Known words, in any language, as whole words. */
const says = (text: string, word: keyof (typeof WORDINGS)[number]['known']) =>
  WORDINGS.some((w) => new RegExp(`(^|[^\\p{L}])(${w.known[word]})(?![\\p{L}])`, 'iu').test(text));
const isOnly = (text: string, word: keyof (typeof WORDINGS)[number]['known']) =>
  WORDINGS.some((w) => new RegExp(`^(${w.known[word]})$`, 'iu').test(text));

/** Pure: the day in words for the comment: "12 July 2026", "12.7.2026". */
function dayText(iso: string | null | undefined, language: Language): string | null {
  if (!iso) return null;
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(localeFor(language), {
    day: 'numeric',
    month: RECEIPT_WORDING[language].month,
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
  // "Deposit" on its own is how it was paid, said at the start of the comment (receiptPartOf).
  const label = PARTS.some((part) => isOnly(clean(facts.label), part)) ? '' : clean(facts.label);
  const known = [clean(facts.offeringName), label].filter(Boolean).join(': ');
  if (known) return known;
  const typed = clean(facts.typed);
  if (typed && !clean(facts.label) && !PARTS.some((part) => isOnly(typed, part))) return typed;
  const { work, things } = RECEIPT_WORDING[language];
  const kind = clean(facts.sheetKind);
  // The kind of work can itself be the thing paid for ("Coaching").
  const kindThing = THINGS.find((thing) => isOnly(kind, thing));
  if (kindThing && !facts.sheetPay?.thing) return things[kindThing];
  const thing = facts.sheetPay?.thing;
  const word = thing ? things[thing] : withStudioWords(work[studio.work], studio.words, language);
  return kind ? `${word} (${kind})` : word;
}

/** Pure: a deposit, the balance, or a payment like any other. */
export function receiptPartOf(facts: Pick<ReceiptCommentFacts, 'label' | 'typed' | 'sheetPay'>): ReceiptPart {
  const named = clean(facts.label) || clean(facts.typed);
  return PARTS.find((part) => isOnly(named, part)) ?? facts.sheetPay?.part ?? 'payment';
}

/** Pure: a comment from what it was for and the day. */
export function receiptCommentFor(
  what: string,
  paidOn: string | null | undefined,
  language: Language,
  part: ReceiptPart = 'payment',
): string {
  const date = dayText(paidOn, language);
  const text = (date ? RECEIPT_WORDING[language].comment : RECEIPT_WORDING[language].noDate)[part].replace('{date}', date ?? '');
  const room = RECEIPT_COMMENT_MAX - text.replace('{what}', '').length;
  return text.replace('{what}', () => clean(what).slice(0, room).trim());
}

/**
 * Receipt settings (owner, 29 Dec 2026: "the default comment that selects the data we have for the
 * shoot"): the studio picks which details a receipt's comment starts with, in this order. A detail
 * the payment doesn't have is left out, never guessed; with none, the comment is blank (the
 * invoicing service's line then says "Payment"). Never the studio's own notes on a project: a
 * receipt goes to the client.
 */
export const RECEIPT_COMMENT_PARTS = ['title', 'payment_name', 'shoot_date', 'location', 'quote_notes', 'paid_on'] as const;
export type ReceiptCommentPart = (typeof RECEIPT_COMMENT_PARTS)[number];
/** What a studio starts with (owner, 29 Dec 2026: "shoot date and shoot title"). */
export const DEFAULT_RECEIPT_COMMENT_PARTS: readonly ReceiptCommentPart[] = ['title', 'shoot_date'];

/** Pure: a studio's saved details, in the fixed order, unknown ones dropped. Never saved: the default. */
export function receiptCommentParts(saved: readonly string[] | null | undefined): ReceiptCommentPart[] {
  const list = saved ?? DEFAULT_RECEIPT_COMMENT_PARTS;
  return RECEIPT_COMMENT_PARTS.filter((part) => list.includes(part));
}

/** Pure: what it was for, only from what is known (the quote's title, the package, what was typed or the sheet says). */
export function receiptTitleOf(facts: Omit<ReceiptCommentFacts, 'paidOn'>): string | null {
  const typed = clean(facts.typed);
  const known =
    clean(facts.title) ||
    clean(facts.offeringName) ||
    (typed && !PARTS.some((part) => isOnly(typed, part)) ? typed : '') ||
    clean(facts.sheetKind);
  return known || null;
}

/** Pure: the comment a payment starts with, from the details the studio chose. Blank when none is known. */
export function receiptComment(
  facts: ReceiptCommentFacts,
  parts: readonly string[] | null | undefined,
  language: Language,
): string {
  const words: Record<ReceiptCommentPart, () => string | null> = {
    title: () => receiptTitleOf(facts),
    payment_name: () => clean(facts.label) || null,
    shoot_date: () => dayText(facts.shootDate, language),
    location: () => clean(facts.location) || null,
    quote_notes: () => clean(facts.quoteNotes) || null,
    paid_on: () => {
      const day = dayText(facts.paidOn, language);
      return day ? RECEIPT_WORDING[language].received.replace('{date}', day) : null;
    },
  };
  const text = receiptCommentParts(parts)
    .map((part) => words[part]())
    .filter((w): w is string => !!w)
    .join(', ');
  return text.slice(0, RECEIPT_COMMENT_MAX).trim();
}

/** What is saved on a payment that its comment is made from: one reading for the server and every screen. */
export interface PaymentForComment {
  paid_at?: string | null;
  description?: string | null;
  /** The month it paid for, "2026-11". */
  paid_for_period?: string | null;
  /** An imported payment (isImportedPayment): its own text is the sheet's shorthand, not words for a client. */
  imported?: boolean;
  offeringName?: string | null;
  /** The payment on a project it paid ("Deposit"). */
  requestLabel?: string | null;
  /** The row's other columns, for an imported payment. */
  extra?: unknown;
  /** The quotes of the shoot or project it paid for (quoteOfShoot picks one). */
  quotes?: ReadonlyArray<QuoteForComment> | null;
  /** When the shoot, project or appointment is booked. */
  shootStartsAt?: string | null;
  /** Where, from the project's details. */
  location?: string | null;
}

export interface QuoteForComment {
  title?: string | null;
  shoot_date?: string | null;
  notes?: string | null;
  status?: string | null;
  created_at?: string | null;
}

/** Pure: the quote a shoot's receipts speak of: the accepted one, else the newest. */
export function quoteOfShoot(quotes: ReadonlyArray<QuoteForComment> | null | undefined): QuoteForComment | null {
  if (!quotes?.length) return null;
  const newest = [...quotes].sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
  return newest.find((q) => q.status === 'accepted') ?? newest[0];
}

/** Pure: the facts a payment's comment is made from. */
export function paymentCommentFacts(payment: PaymentForComment, language: Language): ReceiptCommentFacts {
  const quote = quoteOfShoot(payment.quotes);
  return {
    title: quote?.title,
    shootDate: payment.shootStartsAt || quote?.shoot_date,
    location: payment.location,
    // "Notes for the client" on the quote. Never the project's own Notes (the studio's).
    quoteNotes: quote?.notes,
    offeringName: payment.offeringName,
    label: clean(payment.requestLabel) || receiptMonth(payment.paid_for_period, language),
    typed: payment.imported ? null : typedWhatFor(payment.description),
    sheetKind: sheetKindOf(payment.extra),
    sheetPay: sheetPayOf(payment.extra),
    paidOn: payment.paid_at,
  };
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

/** Sheet columns that say what the work was, and what kind of payment it was, by their own heading. */
const KIND_HEADINGS = new RegExp(`^(${WORDINGS.map((w) => w.sheetHeadings).join('|')})$`, 'i');
const PAY_HEADINGS = new RegExp(`^(${WORDINGS.map((w) => w.payHeadings).join('|')})$`, 'i');

/** What is written in the first filled-in column whose heading fits. */
function columnOf(extra: unknown, headings: RegExp): string | null {
  if (!Array.isArray(extra)) return null;
  for (const cell of extra as Array<{ label?: unknown; value?: unknown }>) {
    if (typeof cell?.label !== 'string' || typeof cell.value !== 'string') continue;
    const value = clean(cell.value);
    if (headings.test(clean(cell.label)) && value) return value;
  }
  return null;
}

/** Pure: what the studio's sheet calls the work, from a column that is headed so. Null when no column says. */
export function sheetKindOf(extra: unknown): string | null {
  const value = columnOf(extra, KIND_HEADINGS);
  return value && value.length <= 60 ? value : null;
}

/** Pure: what the sheet says of the payment itself: known words only, never the rest of what is written there. */
export function sheetPayOf(extra: unknown): SheetPay | null {
  const value = columnOf(extra, PAY_HEADINGS);
  if (!value) return null;
  const part = PARTS.find((p) => says(value, p)) ?? 'payment';
  const thing = THINGS.find((w) => says(value, w)) ?? null;
  return part === 'payment' && !thing ? null : { part, thing };
}
