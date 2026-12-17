/* @ts-self-types="./shopCart.d.ts" */
export function shopCartTotalMinor(lines) {
    return lines.reduce((sum, line) => sum + line.item.price_minor * line.quantity, 0);
}
