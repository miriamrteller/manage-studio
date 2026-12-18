/* @ts-self-types="./currency.d.ts" */
/** The currency a studio works in until it picks another. */
export const DEFAULT_CURRENCY = 'ILS';
/**
 * The first currency code given, in capitals: for example the class's own
 * currency, then the studio's. With none, the default currency.
 */
export function currencyOf(...codes) {
    for (const code of codes) {
        if (typeof code === 'string' && code.trim())
            return code.trim().toUpperCase();
    }
    return DEFAULT_CURRENCY;
}
