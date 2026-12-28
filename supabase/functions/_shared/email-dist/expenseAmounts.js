/* @ts-self-types="./expenseAmounts.d.ts" */
/**
 * The total is what was paid; VAT is what the receipt prints; before VAT is the rest
 * (owner, 23 Dec 2026: VAT kept separately so a licensed dealer can record it).
 */
export function computeExpenseAmounts(input) {
    const vat = input.vatMinor ?? 0;
    return {
        pretaxAmountMinor: input.amountMinor - vat,
        vatAmountMinor: vat,
        totalAmountMinor: input.amountMinor,
    };
}
/** VAT must be zero, or more than zero and less than the total. */
export function isExpenseVatValid(amountMinor, vatMinor) {
    return vatMinor === 0 || (vatMinor > 0 && vatMinor < amountMinor);
}
/** Total paid and VAT printed on the receipts, corrections included (they are negative). */
export function sumExpenseVat(rows) {
    return rows.reduce((sum, row) => ({ totalMinor: sum.totalMinor + row.total_amount_minor, vatMinor: sum.vatMinor + row.vat_amount_minor }), { totalMinor: 0, vatMinor: 0 });
}
