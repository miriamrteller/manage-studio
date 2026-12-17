/**
 * Money is stored and passed around in minor units (agorot for ILS). These are
 * the only conversions to and from what people type and see.
 */

const MINOR_PER_MAJOR = 100;

export function minorToMajor(amountMinor: number): number {
  return amountMinor / MINOR_PER_MAJOR;
}

export function majorToMinor(amountMajor: number): number {
  return Math.round(amountMajor * MINOR_PER_MAJOR);
}

interface AmountInputOptions {
  /** Zero is a real amount here (e.g. a free quote line), not "nothing set". */
  allowZero?: boolean;
}

/** Major units with two decimals, as payment providers expect: 12345 → "123.45". */
export function minorToDecimalString(amountMinor: number): string {
  return minorToMajor(amountMinor).toFixed(2);
}

/** For an amount box: 35000 → "350", 35050 → "350.50"; nothing set → "". */
export function amountInputFromMinor(
  amountMinor: number | null | undefined,
  { allowZero = false }: AmountInputOptions = {},
): string {
  if (amountMinor == null || amountMinor < 0 || (amountMinor === 0 && !allowZero)) return '';
  const major = minorToMajor(amountMinor);
  return Number.isInteger(major) ? String(major) : major.toFixed(2);
}

/**
 * What someone typed in an amount box, in minor units. Accepts "350", "350.5",
 * "350,50" (decimal comma), "1,250.50", "1 250" and a leading ₪. Null when it
 * is not an amount, or is zero and zero is not allowed.
 */
export function parseAmountInput(text: string, { allowZero = false }: AmountInputOptions = {}): number | null {
  const compact = text.replace(/[\s\u00a0₪]/g, '');
  const decimalComma = /^\d+,\d{1,2}$/.test(compact);
  const normalised = decimalComma ? compact.replace(',', '.') : compact.replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(normalised)) return null;
  const amountMinor = majorToMinor(Number(normalised));
  return amountMinor > 0 || (allowZero && amountMinor === 0) ? amountMinor : null;
}
