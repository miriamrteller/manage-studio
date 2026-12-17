/**
 * Money is stored and passed around in minor units (agorot for ILS). These are
 * the only conversions to and from what people type and see.
 */
export declare function minorToMajor(amountMinor: number): number;
export declare function majorToMinor(amountMajor: number): number;
interface AmountInputOptions {
    /** Zero is a real amount here (e.g. a free quote line), not "nothing set". */
    allowZero?: boolean;
}
/** Major units with two decimals, as payment providers expect: 12345 → "123.45". */
export declare function minorToDecimalString(amountMinor: number): string;
/** For an amount box: 35000 → "350", 35050 → "350.50"; nothing set → "". */
export declare function amountInputFromMinor(amountMinor: number | null | undefined, { allowZero }?: AmountInputOptions): string;
/**
 * What someone typed in an amount box, in minor units. Accepts "350", "350.5",
 * "350,50" (decimal comma), "1,250.50", "1 250" and a leading ₪. Null when it
 * is not an amount, or is zero and zero is not allowed.
 */
export declare function parseAmountInput(text: string, { allowZero }?: AmountInputOptions): number | null;
export {};
//# sourceMappingURL=money.d.ts.map