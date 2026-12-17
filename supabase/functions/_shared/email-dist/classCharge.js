/* @ts-self-types="./classCharge.d.ts" */
/**
 * The one place that decides what an enrolment is charged. The app, checkout,
 * recorded payments, renewals and emails all call these functions, so a family
 * sees, pays and is reminded of the same amount.
 *
 * The database works each discount out once, when the enrolment is made, and
 * stores it on the enrolment (engagements.discount_minor, first_discount_minor
 * and discount_lines). These functions only read those stored values.
 */
import { parseTermPriceSnapshot } from './termPricing.js';
export const CLASS_DISCOUNT_KINDS = ['sibling', 'extra_class', 'early_bird', 'client', 'coupon'];
export const NO_DISCOUNT = Object.freeze({
    discountMinor: 0,
    firstDiscountMinor: 0,
    lines: [],
});
function isClassDiscountKind(value) {
    return typeof value === 'string' && CLASS_DISCOUNT_KINDS.includes(value);
}
function positiveMinor(value) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}
export function parseDiscountLines(raw) {
    if (!Array.isArray(raw))
        return [];
    return raw.flatMap((item) => {
        if (!item || typeof item !== 'object')
            return [];
        const { kind, amount_minor: amountMinor, first_only: firstOnly, code } = item;
        if (!isClassDiscountKind(kind) || positiveMinor(amountMinor) === 0)
            return [];
        return [
            {
                kind,
                amountMinor: amountMinor,
                ...(firstOnly === true ? { firstOnly: true } : {}),
                ...(typeof code === 'string' && code ? { code } : {}),
            },
        ];
    });
}
export function engagementDiscountFromRow(row) {
    const discountMinor = positiveMinor(row?.discount_minor);
    const firstDiscountMinor = positiveMinor(row?.first_discount_minor);
    if (discountMinor === 0 && firstDiscountMinor === 0)
        return NO_DISCOUNT;
    return { discountMinor, firstDiscountMinor, lines: parseDiscountLines(row?.discount_lines) };
}
/**
 * A term-priced class already has the sibling and early prices inside the term
 * calculation, so only a client's own discount and a coupon still apply.
 */
export function termClassDiscount(discount) {
    const lines = discount.lines.filter((line) => line.kind === 'client' || line.kind === 'coupon');
    const sum = (selected) => selected.reduce((total, line) => total + line.amountMinor, 0);
    const firstDiscountMinor = sum(lines.filter((line) => line.firstOnly));
    const discountMinor = sum(lines.filter((line) => !line.firstOnly));
    return discountMinor === 0 && firstDiscountMinor === 0 ? NO_DISCOUNT : { discountMinor, firstDiscountMinor, lines };
}
export function firstPaymentDiscount(discount) {
    return discount.discountMinor + discount.firstDiscountMinor;
}
export function hasDiscount(discount) {
    return discount.discountMinor > 0 || discount.firstDiscountMinor > 0;
}
export function priceAfterDiscount(priceMinor, discountMinor) {
    return Math.max(0, priceMinor - positiveMinor(discountMinor));
}
export function enrolmentFirstPayment(input) {
    const classDiscount = engagementDiscountFromRow(input.discountRow);
    const listMinor = input.term ? input.term.firstPaymentMinor[input.term.plan] : input.classPriceMinor;
    const discount = input.term ? termClassDiscount(classDiscount) : classDiscount;
    return { listMinor, discount, amountMinor: priceAfterDiscount(listMinor, firstPaymentDiscount(discount)) };
}
/**
 * The first payment from what is saved on the enrolment. A term-priced class
 * whose family has not picked a plan yet has no saved term price, so this uses
 * the class price; checkout works the term out when the family opens it.
 */
export function savedEnrolmentFirstPayment(engagement, classPriceMinor) {
    return enrolmentFirstPayment({
        classPriceMinor,
        term: parseTermPriceSnapshot(engagement.term_price),
        discountRow: engagement,
    });
}
/** Each monthly payment of a term plan: the term's equal payment less any every-payment client discount or coupon. */
export function termMonthlyPayment(monthlyMinor, discount) {
    return priceAfterDiscount(monthlyMinor, termClassDiscount(discount).discountMinor);
}
/** The month (YYYY-MM) a monthly schedule is collecting: its next billing date moves on only once paid. */
export function dueMonth(nextBillingDate) {
    return nextBillingDate.slice(0, 7);
}
/**
 * One month of a monthly plan: a one-off amount for that month, else the
 * student's own monthly amount, else the class price less the every-month
 * class discount. Amounts set by hand replace the discounted price.
 */
export function pickMonthAmount(input) {
    if (input.oneOff && input.oneOff.amount_minor > 0) {
        return { amountMinor: input.oneOff.amount_minor, source: 'one_off', note: input.oneOff.note };
    }
    if (input.studentAmountMinor != null && input.studentAmountMinor > 0) {
        return { amountMinor: input.studentAmountMinor, source: 'student', note: input.studentNote ?? null };
    }
    return {
        amountMinor: priceAfterDiscount(input.classPriceMinor, input.classDiscountMinor),
        source: 'class',
        note: null,
    };
}
