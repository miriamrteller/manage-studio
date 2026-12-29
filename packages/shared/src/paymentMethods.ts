import { amountInputFromMinor } from './money.js';

/**
 * The ways money reaches a studio outside its card provider. The app, the Edge Functions and
 * the emails all use these lists.
 */

/**
 * Recorded by hand with "Record a payment" or from an imported sheet. Bit / PayBox is one way.
 * PayPal (27 Dec 2026): offered where the studio has PayPal switched on (Settings › Online payments).
 * 'other' (29 Dec 2026): one of the studio's own ways (Zelle, Venmo …), recorded with the way's
 * name in payments.payment_method_name. Offered only for the studio's own ways that are on.
 */
export const MANUAL_PAYMENT_METHODS = ['cash', 'bank_transfer', 'bit', 'paypal', 'other'] as const;
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];

/**
 * Every value payments.payment_method may hold, the same list as the database check
 * (payments_payment_method_check). Everything that reads a stored payment uses this list.
 */
export const PAYMENT_METHODS = ['card', ...MANUAL_PAYMENT_METHODS] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === 'string' && (PAYMENT_METHODS as readonly string[]).includes(value);
}

export function isManualPaymentMethod(value: string | null | undefined): value is ManualPaymentMethod {
  return (MANUAL_PAYMENT_METHODS as readonly string[]).includes(value ?? '');
}

/** Pure: an imported sheet's method text as one of ours, or null when it can't be told. */
export function manualPaymentMethodFromText(value: string | null | undefined): ManualPaymentMethod | null {
  const text = String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (/\b(bit|paybox|pay box)\b|ביט|פייבוקס/.test(text)) return 'bit';
  if (/\bpay ?pal\b|פייפאל|פיי פאל/.test(text)) return 'paypal';
  if (/\bcash\b|מזומן/.test(text)) return 'cash';
  if (/\b(bank|transfer|wire)\b|העברה|בנק/.test(text)) return 'bank_transfer';
  return null;
}

/**
 * What "Record a payment" offers and sends: a built-in method, or one of the studio's own ways
 * as own:<id>. An own way goes to the server as method 'other' with own_way <id>; the server
 * reads its name from the studio's ways and keeps it on the payment (payment_method_name).
 */
export type RecordMethod = Exclude<ManualPaymentMethod, 'other'> | OwnWayMethod;

/** Pure: the request fields for a recorded method. */
export function recordMethodBody(method: RecordMethod): { method: ManualPaymentMethod; own_way?: string } {
  return isOwnWayMethod(method) ? { method: 'other', own_way: method.slice(4) } : { method };
}

/** The PayPal reference a studio may add when it records a PayPal payment, like the database check. */
export const PAYER_REFERENCE_MAX = 100;

/**
 * Pure: the reference to keep with a recorded payment (payments.payer_reference): one line of
 * plain text, at most PAYER_REFERENCE_MAX. Only a PayPal payment has one; anything else, null.
 */
export function payerReferenceFor(method: unknown, raw: unknown): string | null {
  if (method !== 'paypal' || typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const text = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, PAYER_REFERENCE_MAX) : null;
}

/**
 * Ways a client pays the studio directly, switched on in Settings > Online payments.
 * PayPal (owner yes, 24 Dec 2026): the studio's own PayPal.Me link, opened with the amount.
 */
export const PAY_DIRECT_METHODS = ['bit', 'paypal', 'bank', 'cash', 'cheque'] as const;
export type FixedPayDirectMethod = (typeof PAY_DIRECT_METHODS)[number];

/**
 * The studio's own ways (owner, 29 Dec 2026: "add other in payment options, eg zell, custom"):
 * a way it names itself (Zelle, Venmo, Wise …) with its own instructions. A client's choice of
 * one is kept as "own:<id>", the way's id in tenant_pay_ways.own_ways (the database check holds
 * the same pattern).
 */
export type OwnWayMethod = `own:${string}`;
export type PayDirectMethod = FixedPayDirectMethod | OwnWayMethod;

export const OWN_WAY_ID_PATTERN = /^[a-z0-9]{1,12}$/;
export const OWN_WAYS_MAX = 5;
export const OWN_WAY_NAME_MAX = 40;

export function isOwnWayMethod(value: unknown): value is OwnWayMethod {
  return typeof value === 'string' && value.startsWith('own:') && OWN_WAY_ID_PATTERN.test(value.slice(4));
}

export function ownWayMethod(id: string): OwnWayMethod {
  return `own:${id}`;
}

export function isPayDirectMethod(value: unknown): value is PayDirectMethod {
  return (typeof value === 'string' && (PAY_DIRECT_METHODS as readonly string[]).includes(value)) || isOwnWayMethod(value);
}

/** Bit, PayPal and bank transfer ask for a payment screenshot; cash and cheque just confirm. */
export const PROOF_METHODS: readonly FixedPayDirectMethod[] = ['bit', 'paypal', 'bank'];

/**
 * Pure: does this way ask for a payment screenshot? Bit, PayPal and bank transfer always do;
 * a studio's own way does when the studio ticked "Ask for a payment screenshot". The one rule
 * for every page, Edge Function and reminder.
 */
export function methodAsksForProof(method: PayDirectMethod | null | undefined, ways?: readonly PayDirectWay[] | null): boolean {
  if (!method) return false;
  if (isOwnWayMethod(method)) return ways?.find((w) => w.method === method)?.proof === true;
  return (PROOF_METHODS as readonly string[]).includes(method);
}

/** Pure: the name a studio gave its own way ("Zelle"), from the ways on offer; null for the others. */
export function ownWayName(method: PayDirectMethod | null | undefined, ways?: readonly PayDirectWay[] | null): string | null {
  if (!isOwnWayMethod(method)) return null;
  return ways?.find((w) => w.method === method)?.name ?? null;
}

export const PROOF_MAX_BYTES = 5 * 1024 * 1024;
/**
 * Payment screenshots are shrunk in the browser before they are sent (owner, 24 Dec 2026:
 * "if a screenshot is too big just shrink it"). Only what is needed to fit, so the amount,
 * date and reference stay readable on any screenshot:
 * - the short side is kept up to 1600px (every phone screenshot keeps its full width; a 4K or
 *   5K computer screen comes down to 1600px tall, still sharp text);
 * - a long scrolling screenshot keeps its width until it passes 16 million pixels in all, the
 *   most a phone browser can redraw (MAX_DRAW_PIXELS in apps/web/src/lib/shrinkImage.ts), and
 *   only then is made narrower.
 */
export const PROOF_MAX_SHORT_SIDE = 1600;
/** A screenshot this small that already fits PROOF_MAX_SIDE is sent as it is. */
export const PROOF_KEEP_BELOW_BYTES = 1_500_000;
export const PROOF_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type ProofImageType = (typeof PROOF_IMAGE_TYPES)[number];

export function isProofImageType(type: string): type is ProofImageType {
  return (PROOF_IMAGE_TYPES as readonly string[]).includes(type);
}

export interface PayDirectWay {
  method: PayDirectMethod;
  /** Bit: the phone. PayPal: the PayPal.Me name. Bank: the transfer details. Cash / cheque / own way: instructions, or null. */
  details: string | null;
  /** A studio's own way only: the name it gave it ("Zelle"). */
  name?: string;
  /** A studio's own way only: ask the client for a payment screenshot. */
  proof?: boolean;
}

/** One of the studio's own ways, as kept in tenant_pay_ways.own_ways. */
export interface OwnPayWay {
  id: string;
  name: string;
  details: string | null;
  proof: boolean;
}

/** Pure: one line of plain text, no control characters, at most `max` long. */
function oneLine(raw: unknown, max: number): string | null {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const text = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, max).trim() : null;
}

/** Pure: an own way's name as kept and shown ("Zelle"), else null. */
export function ownWayNameText(raw: unknown): string | null {
  return oneLine(raw, OWN_WAY_NAME_MAX);
}

/**
 * Pure: the studio's own ways from the stored value, safe to show: at most OWN_WAYS_MAX, each
 * with a valid id and a name, ids unique. Anything else is left out.
 */
export function cleanOwnWays(raw: unknown): OwnPayWay[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const ways: OwnPayWay[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const id = typeof r.id === 'string' && OWN_WAY_ID_PATTERN.test(r.id) ? r.id : null;
    const name = ownWayNameText(r.name);
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    ways.push({ id, name, details: cleanDetails(r.details), proof: r.proof === true });
    if (ways.length >= OWN_WAYS_MAX) break;
  }
  return ways;
}

/** Pure: a new id for an own way, not used by the others ("w1", "w2" …). */
export function newOwnWayId(taken: readonly { id: string }[]): string {
  const ids = new Set(taken.map((w) => w.id));
  for (let n = 1; ; n++) if (!ids.has(`w${n}`)) return `w${n}`;
}

export const BIT_PHONE_MAX = 30;
/** Bank details and cash / cheque instructions, like the database check. */
export const PAY_DETAILS_MAX = 500;

export interface PayDirect {
  ways: PayDirectWay[];
}

/** Keeps only what a phone number may hold (digits, spaces, + - ( )), like the database check. */
export function bitPhoneInput(value: string): string {
  return value.replace(/[^0-9+\-() ]/g, '').slice(0, BIT_PHONE_MAX);
}

/** Pure: a phone safe to show (digits, spaces, + - ( ) only), else null. */
export function cleanBitPhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const phone = raw.replace(/\s+/g, ' ').trim();
  if (!phone || phone.length > BIT_PHONE_MAX || !/^[0-9+\-() ]+$/.test(phone) || !/\d/.test(phone)) return null;
  return phone;
}

export const PAYPAL_ME_MAX = 64;

/**
 * Pure: the PayPal.Me name from what the studio pasted ("paypal.me/name", a full https link,
 * or the name alone), else null. Letters, digits, dot, dash and underscore only, so it is safe
 * in a link. The database holds the name alone (tenant_pay_ways.paypal_me).
 */
export function payPalMeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  const link = /^(paypal\.me|paypal\.com\/paypalme)\//i;
  // A link to anywhere but PayPal.Me is not a PayPal.Me link.
  if (/[/?#]/.test(text) && !link.test(text)) return null;
  const name = text.replace(link, '').replace(/^@/, '').split(/[/?#]/)[0];
  if (!name || name.length > PAYPAL_ME_MAX || !/^[A-Za-z0-9._-]+$/.test(name)) return null;
  // Only the address, with no name after it.
  if (/^(www\.)?paypal\.(me|com)$/i.test(name)) return null;
  return name;
}

/** Pure: "paypal.me/name", as the studio and the client read it. */
export function payPalMeText(name: string): string {
  return `paypal.me/${name}`;
}

/**
 * Pure: the client's PayPal.Me link with the amount and currency at the end, as PayPal's help
 * page shows (paypal.me/name/25AUD: https://www.paypal.com/paypalme/pages/faqs). No amount:
 * the plain link, and the client types the amount in PayPal.
 */
export function payPalMeUrl(name: string, amountMinor?: number | null, currency?: string | null): string {
  const base = `https://paypal.me/${encodeURIComponent(name)}`;
  if (!amountMinor || amountMinor <= 0 || !Number.isFinite(amountMinor)) return base;
  const code = /^[A-Za-z]{3}$/.test(currency ?? '') ? currency!.toUpperCase() : 'ILS';
  return `${base}/${amountInputFromMinor(amountMinor)}${code}`;
}

/** Pure: studio text as plain text: no control characters, at most 10 lines, capped length. */
export function cleanDetails(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const lines = raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 10);
  const text = lines.join('\n').slice(0, PAY_DETAILS_MAX).trim();
  return text || null;
}

/** The tenant_pay_ways columns the app and the Edge Functions read, in one place. */
export const PAY_WAYS_COLUMNS =
  'accepts_bit, bit_phone, accepts_paypal, paypal_me, accepts_bank, bank_details, accepts_cash, cash_instructions, accepts_cheque, cheque_instructions, accepts_own, own_ways';

export interface PayDirectSettingsRow {
  accepts_bit?: unknown;
  bit_phone?: unknown;
  accepts_paypal?: unknown;
  paypal_me?: unknown;
  accepts_bank?: unknown;
  bank_details?: unknown;
  accepts_cash?: unknown;
  cash_instructions?: unknown;
  accepts_cheque?: unknown;
  cheque_instructions?: unknown;
  accepts_own?: unknown;
  own_ways?: unknown;
}

/** Pure: the ways clients see, from the studio's settings row; null when none is on. */
export function payDirectFromSettings(row: PayDirectSettingsRow | null | undefined): PayDirect | null {
  if (!row) return null;
  const ways: PayDirectWay[] = [];
  const bit = row.accepts_bit === true ? cleanBitPhone(row.bit_phone) : null;
  if (bit) ways.push({ method: 'bit', details: bit });
  const paypal = row.accepts_paypal === true ? payPalMeName(row.paypal_me) : null;
  if (paypal) ways.push({ method: 'paypal', details: paypal });
  const bank = row.accepts_bank === true ? cleanDetails(row.bank_details) : null;
  if (bank) ways.push({ method: 'bank', details: bank });
  if (row.accepts_cash === true) ways.push({ method: 'cash', details: cleanDetails(row.cash_instructions) });
  if (row.accepts_cheque === true) ways.push({ method: 'cheque', details: cleanDetails(row.cheque_instructions) });
  if (row.accepts_own === true) {
    for (const own of cleanOwnWays(row.own_ways)) {
      ways.push({ method: ownWayMethod(own.id), details: own.details, name: own.name, proof: own.proof });
    }
  }
  return ways.length ? { ways } : null;
}

/** Pure: does any way on offer ask for a payment screenshot (Bit, PayPal, bank transfer, an own way with the tick)? */
export function asksForProof(pay: PayDirect | null): boolean {
  return Boolean(pay?.ways.some((w) => methodAsksForProof(w.method, pay.ways)));
}
