/* @ts-self-types="./receiptComment.d.ts" */
import { withStudioWords } from './config/studio-words.js';
import { RECEIPT_WORDING } from './i18n/receipt-wording.js';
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
const WORDINGS = Object.values(RECEIPT_WORDING);
const PARTS = ['deposit', 'balance'];
const THINGS = Object.keys(RECEIPT_WORDING.en.things);
/** Known words, in any language, as whole words. */
const says = (text, word) => WORDINGS.some((w) => new RegExp(`(^|[^\\p{L}])(${w.known[word]})(?![\\p{L}])`, 'iu').test(text));
const isOnly = (text, word) => WORDINGS.some((w) => new RegExp(`^(${w.known[word]})$`, 'iu').test(text));
/** Pure: the day in words for the comment: "12 July 2026", "12.7.2026". */
function dayText(iso, language) {
    if (!iso)
        return null;
    const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso);
    if (Number.isNaN(date.getTime()))
        return null;
    return new Intl.DateTimeFormat(localeFor(language), {
        day: 'numeric',
        month: RECEIPT_WORDING[language].month,
        year: 'numeric',
        timeZone: STUDIO_TIME_ZONE,
    }).format(date);
}
const clean = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
/** Pure: what the payment was for, from what is known; never a guess. */
export function receiptWhatFor(facts, studio, language) {
    // "Deposit" on its own is how it was paid, said at the start of the comment (receiptPartOf).
    const label = PARTS.some((part) => isOnly(clean(facts.label), part)) ? '' : clean(facts.label);
    const known = [clean(facts.offeringName), label].filter(Boolean).join(': ');
    if (known)
        return known;
    const typed = clean(facts.typed);
    if (typed && !clean(facts.label) && !PARTS.some((part) => isOnly(typed, part)))
        return typed;
    const { work, things } = RECEIPT_WORDING[language];
    const kind = clean(facts.sheetKind);
    // The kind of work can itself be the thing paid for ("Coaching").
    const kindThing = THINGS.find((thing) => isOnly(kind, thing));
    if (kindThing && !facts.sheetPay?.thing)
        return things[kindThing];
    const thing = facts.sheetPay?.thing;
    const word = thing ? things[thing] : withStudioWords(work[studio.work], studio.words, language);
    return kind ? `${word} (${kind})` : word;
}
/** Pure: a deposit, the balance, or a payment like any other. */
export function receiptPartOf(facts) {
    const named = clean(facts.label) || clean(facts.typed);
    return PARTS.find((part) => isOnly(named, part)) ?? facts.sheetPay?.part ?? 'payment';
}
/** Pure: a comment from what it was for and the day. */
export function receiptCommentFor(what, paidOn, language, part = 'payment') {
    const date = dayText(paidOn, language);
    const text = (date ? RECEIPT_WORDING[language].comment : RECEIPT_WORDING[language].noDate)[part].replace('{date}', date ?? '');
    const room = RECEIPT_COMMENT_MAX - text.replace('{what}', '').length;
    return text.replace('{what}', () => clean(what).slice(0, room).trim());
}
/** Pure: the comment a payment starts with. */
export function receiptComment(facts, studio, language) {
    return receiptCommentFor(receiptWhatFor(facts, studio, language), facts.paidOn, language, receiptPartOf(facts));
}
/** Pure: the facts a payment's comment is made from. */
export function paymentCommentFacts(payment, language) {
    return {
        offeringName: payment.offeringName,
        label: clean(payment.requestLabel) || receiptMonth(payment.paid_for_period, language),
        typed: payment.imported ? null : typedWhatFor(payment.description),
        sheetKind: sheetKindOf(payment.extra),
        sheetPay: sheetPayOf(payment.extra),
        paidOn: payment.paid_at,
    };
}
/** Pure: the work word for a studio's ways of working (Settings > How you work). */
export function receiptWorkOf(modes) {
    if (modes.projects)
        return 'project';
    return modes.appointments ? 'appointment' : 'classes';
}
/** Texts OpalSwift itself wrote on a payment ("Balance — manual cash"), and any code: never on a receipt. */
const OUR_OWN_WORDS = /\bmanual[ _](cash|bank|bit|paypal|other|card)|^rest of |\bpending\b|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i;
/** Pure: what the studio typed on a payment, or null when the text is OpalSwift's own. */
export function typedWhatFor(description) {
    // "Balance — manual cash": the words before the dash are what it was for.
    const text = clean(description).replace(/\s*[—:-]\s*manual[ _].*$/i, '');
    return text && !OUR_OWN_WORDS.test(text) ? text : null;
}
/** Pure: "2026-11" as the month in words, for a monthly payment. */
export function receiptMonth(period, language) {
    if (!/^\d{4}-\d{2}$/.test(period ?? ''))
        return null;
    return new Intl.DateTimeFormat(localeFor(language), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${period}-01T12:00:00Z`));
}
/** Sheet columns that say what the work was, and what kind of payment it was, by their own heading. */
const KIND_HEADINGS = new RegExp(`^(${WORDINGS.map((w) => w.sheetHeadings).join('|')})$`, 'i');
const PAY_HEADINGS = new RegExp(`^(${WORDINGS.map((w) => w.payHeadings).join('|')})$`, 'i');
/** What is written in the first filled-in column whose heading fits. */
function columnOf(extra, headings) {
    if (!Array.isArray(extra))
        return null;
    for (const cell of extra) {
        if (typeof cell?.label !== 'string' || typeof cell.value !== 'string')
            continue;
        const value = clean(cell.value);
        if (headings.test(clean(cell.label)) && value)
            return value;
    }
    return null;
}
/** Pure: what the studio's sheet calls the work, from a column that is headed so. Null when no column says. */
export function sheetKindOf(extra) {
    const value = columnOf(extra, KIND_HEADINGS);
    return value && value.length <= 60 ? value : null;
}
/** Pure: what the sheet says of the payment itself: known words only, never the rest of what is written there. */
export function sheetPayOf(extra) {
    const value = columnOf(extra, PAY_HEADINGS);
    if (!value)
        return null;
    const part = PARTS.find((p) => says(value, p)) ?? 'payment';
    const thing = THINGS.find((w) => says(value, w)) ?? null;
    return part === 'payment' && !thing ? null : { part, thing };
}
