export interface ExpenseAmountInput {
    /** What was paid, VAT included. */
    amountMinor: number;
    /** VAT printed on the receipt (0 when it shows none). Never worked out by the app. */
    vatMinor?: number;
}
export interface ExpenseAmountBreakdown {
    pretaxAmountMinor: number;
    vatAmountMinor: number;
    totalAmountMinor: number;
}
/**
 * The total is what was paid; VAT is what the receipt prints; before VAT is the rest
 * (owner, 23 Dec 2026: VAT kept separately so a licensed dealer can record it).
 */
export declare function computeExpenseAmounts(input: ExpenseAmountInput): ExpenseAmountBreakdown;
/** VAT must be zero, or more than zero and less than the total. */
export declare function isExpenseVatValid(amountMinor: number, vatMinor: number): boolean;
/** Total paid and VAT printed on the receipts, corrections included (they are negative). */
export declare function sumExpenseVat(rows: ReadonlyArray<{
    total_amount_minor: number;
    vat_amount_minor: number;
}>): {
    totalMinor: number;
    vatMinor: number;
};
//# sourceMappingURL=expenseAmounts.d.ts.map