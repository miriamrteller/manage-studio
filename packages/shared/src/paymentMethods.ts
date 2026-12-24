/**
 * The ways money reaches a studio outside its card provider. The app, the Edge Functions and
 * the emails all use these lists.
 */

/** Recorded by hand with "Record a payment" or from an imported sheet. Bit / PayBox is one way. */
export const MANUAL_PAYMENT_METHODS = ['cash', 'bank_transfer', 'bit'] as const;
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];

export function isManualPaymentMethod(value: string | null | undefined): value is ManualPaymentMethod {
  return (MANUAL_PAYMENT_METHODS as readonly string[]).includes(value ?? '');
}

/** Pure: an imported sheet's method text as one of ours, or null when it can't be told. */
export function manualPaymentMethodFromText(value: string | null | undefined): ManualPaymentMethod | null {
  const text = String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (/\b(bit|paybox|pay box)\b|ביט|פייבוקס/.test(text)) return 'bit';
  if (/\bcash\b|מזומן/.test(text)) return 'cash';
  if (/\b(bank|transfer|wire)\b|העברה|בנק/.test(text)) return 'bank_transfer';
  return null;
}

/** Ways a client pays the studio directly, switched on in Settings > Online payments. */
export const PAY_DIRECT_METHODS = ['bit', 'bank', 'cash', 'cheque'] as const;
export type PayDirectMethod = (typeof PAY_DIRECT_METHODS)[number];

export function isPayDirectMethod(value: unknown): value is PayDirectMethod {
  return typeof value === 'string' && (PAY_DIRECT_METHODS as readonly string[]).includes(value);
}

/** Bit and bank transfer ask for a payment screenshot; cash and cheque just confirm. */
export const PROOF_METHODS: readonly PayDirectMethod[] = ['bit', 'bank'];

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
  /** Bit: the phone. Bank: the transfer details. Cash / cheque: instructions, or null. */
  details: string | null;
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

export interface PayDirectSettingsRow {
  accepts_bit?: unknown;
  bit_phone?: unknown;
  accepts_bank?: unknown;
  bank_details?: unknown;
  accepts_cash?: unknown;
  cash_instructions?: unknown;
  accepts_cheque?: unknown;
  cheque_instructions?: unknown;
}

/** Pure: the ways clients see, from the studio's settings row; null when none is on. */
export function payDirectFromSettings(row: PayDirectSettingsRow | null | undefined): PayDirect | null {
  if (!row) return null;
  const ways: PayDirectWay[] = [];
  const bit = row.accepts_bit === true ? cleanBitPhone(row.bit_phone) : null;
  if (bit) ways.push({ method: 'bit', details: bit });
  const bank = row.accepts_bank === true ? cleanDetails(row.bank_details) : null;
  if (bank) ways.push({ method: 'bank', details: bank });
  if (row.accepts_cash === true) ways.push({ method: 'cash', details: cleanDetails(row.cash_instructions) });
  if (row.accepts_cheque === true) ways.push({ method: 'cheque', details: cleanDetails(row.cheque_instructions) });
  return ways.length ? { ways } : null;
}

/** Pure: does any way on offer ask for a payment screenshot (Bit, bank transfer)? */
export function asksForProof(pay: PayDirect | null): boolean {
  return Boolean(pay?.ways.some((w) => PROOF_METHODS.includes(w.method)));
}
