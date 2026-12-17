/* @ts-self-types="./enrolmentPrice.d.ts" */
import { parseTermPriceSnapshot } from './termPricing.js';
/** Client and coupon lines: the only class discounts that still count on a term-priced enrolment. */
function termLinesOff(row, firstPayment) {
    return (row.discount_lines ?? [])
        .filter((line) => line.kind === 'client' || line.kind === 'coupon')
        .filter((line) => firstPayment || !line.first_only)
        .reduce((sum, line) => sum + (Number(line.amount_minor) || 0), 0);
}
function ownMonthly(row) {
    const own = row.own_monthly_minor;
    return own != null && own > 0 ? own : null;
}
/**
 * The first payment of an enrolment waiting for payment. Undefined when nothing is known
 * (no term price, no own price and no class price).
 */
export function enrolmentFirstPaymentMinor(row, classPriceMinor) {
    const term = parseTermPriceSnapshot(row.term_price);
    const own = ownMonthly(row);
    if (term) {
        if (term.plan === 'monthly' && own !== null) {
            return Math.max(0, own - (term.trialCreditMinor ?? 0));
        }
        return Math.max(0, term.firstPaymentMinor[term.plan] - termLinesOff(row, true));
    }
    if (own !== null)
        return Math.max(0, own - (row.first_discount_minor ?? 0));
    if (classPriceMinor == null)
        return undefined;
    const priced = Math.max(0, classPriceMinor - (row.discount_minor ?? 0));
    return Math.max(0, priced - (row.first_discount_minor ?? 0));
}
/**
 * One month of a monthly plan, from the second month on. A one-off amount for a month
 * (set on the monthly plan) is the caller's to apply first. Undefined when nothing is known.
 */
export function enrolmentMonthlyMinor(row, classPriceMinor) {
    const own = ownMonthly(row);
    if (own !== null)
        return own;
    const term = parseTermPriceSnapshot(row.term_price);
    if (term)
        return Math.max(0, term.monthlyMinor - termLinesOff(row, false));
    if (classPriceMinor == null)
        return undefined;
    return Math.max(0, classPriceMinor - (row.discount_minor ?? 0));
}
/**
 * A term price with the client's own price a month in place of the term's monthly payment.
 * Paying the whole term up front is then their months at that price less the studio's up-front
 * discount, rounded DOWN to the studio's rounding (owner, 17 Dec 2026: ₪190 × 5 = ₪950, 5% off
 * = ₪902.50, so ₪900). Used where the term price is worked out, so the pay page shows it.
 */
export function withOwnMonthlyPrice(price, ownMonthlyMinor, roundMinor = 500) {
    if (ownMonthlyMinor == null || !(ownMonthlyMinor > 0))
        return price;
    const step = Math.max(1, Math.round(roundMinor));
    const months = Math.max(1, price.months.length);
    const upfrontMinor = Math.floor((ownMonthlyMinor * months * (1 - Math.max(0, price.upfrontPct) / 100)) / step) * step;
    const credit = Math.max(0, price.trialCreditMinor ?? 0);
    return {
        ...price,
        monthlyMinor: ownMonthlyMinor,
        upfrontMinor,
        ownMonthlyMinor,
        termMonthlyMinor: price.termMonthlyMinor ?? price.monthlyMinor,
        termUpfrontMinor: price.termUpfrontMinor ?? price.upfrontMinor,
        firstPaymentMinor: {
            monthly: Math.max(0, ownMonthlyMinor - credit),
            upfront: Math.max(0, upfrontMinor - credit),
        },
    };
}
/** The month (YYYY-MM) a first payment pays for: the term's first month, else the given date's month. */
export function firstPaymentPeriod(row, today) {
    const term = parseTermPriceSnapshot(row.term_price);
    if (term?.plan === 'upfront')
        return 'term';
    if (term && term.months.length > 0)
        return term.months[0];
    return today.slice(0, 7);
}
