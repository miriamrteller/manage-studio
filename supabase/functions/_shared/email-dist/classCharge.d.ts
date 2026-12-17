/**
 * The one place that decides what an enrolment is charged. The app, checkout,
 * recorded payments, renewals and emails all call these functions, so a family
 * sees, pays and is reminded of the same amount.
 *
 * The database works each discount out once, when the enrolment is made, and
 * stores it on the enrolment (engagements.discount_minor, first_discount_minor
 * and discount_lines). These functions only read those stored values.
 */
import { type PayPlan, type TermPrice } from './termPricing.js';
export declare const CLASS_DISCOUNT_KINDS: readonly ["sibling", "extra_class", "early_bird", "client", "coupon"];
export type ClassDiscountKind = (typeof CLASS_DISCOUNT_KINDS)[number];
export interface ClassDiscountLine {
    kind: ClassDiscountKind;
    amountMinor: number;
    /** Off the first payment only (a first-payment coupon). */
    firstOnly?: boolean;
    /** The coupon code, for a coupon line. */
    code?: string;
}
export interface EngagementDiscount {
    /** Off every charge (every month for a monthly class). */
    discountMinor: number;
    /** Off the first payment only. */
    firstDiscountMinor: number;
    lines: ClassDiscountLine[];
}
export interface EngagementDiscountRow {
    discount_minor?: unknown;
    first_discount_minor?: unknown;
    discount_lines?: unknown;
}
export declare const NO_DISCOUNT: EngagementDiscount;
export declare function parseDiscountLines(raw: unknown): ClassDiscountLine[];
export declare function engagementDiscountFromRow(row: EngagementDiscountRow | null | undefined): EngagementDiscount;
/**
 * A term-priced class already has the sibling and early prices inside the term
 * calculation, so only a client's own discount and a coupon still apply.
 */
export declare function termClassDiscount(discount: EngagementDiscount): EngagementDiscount;
export declare function firstPaymentDiscount(discount: EngagementDiscount): number;
export declare function hasDiscount(discount: EngagementDiscount): boolean;
export declare function priceAfterDiscount(priceMinor: number, discountMinor: number | null | undefined): number;
export type ChosenTermPrice = Pick<TermPrice, 'firstPaymentMinor'> & {
    plan: PayPlan;
};
export interface EnrolmentFirstPayment {
    /** Before any discount: the class price, or the term plan's first payment. */
    listMinor: number;
    /** The discounts that apply to this enrolment's first payment. */
    discount: EngagementDiscount;
    /** What the family pays. */
    amountMinor: number;
}
export declare function enrolmentFirstPayment(input: {
    classPriceMinor: number;
    term: ChosenTermPrice | null;
    discountRow: EngagementDiscountRow | null | undefined;
}): EnrolmentFirstPayment;
/**
 * The first payment from what is saved on the enrolment. A term-priced class
 * whose family has not picked a plan yet has no saved term price, so this uses
 * the class price; checkout works the term out when the family opens it.
 */
export declare function savedEnrolmentFirstPayment(engagement: EngagementDiscountRow & {
    term_price?: unknown;
}, classPriceMinor: number): EnrolmentFirstPayment;
/** Each monthly payment of a term plan: the term's equal payment less any every-payment client discount or coupon. */
export declare function termMonthlyPayment(monthlyMinor: number, discount: EngagementDiscount): number;
export type MonthAmountSource = 'one_off' | 'student' | 'class';
export interface MonthAmount {
    amountMinor: number;
    source: MonthAmountSource;
    /** The admin's reason for a one-off or student amount. */
    note: string | null;
}
/** The month (YYYY-MM) a monthly schedule is collecting: its next billing date moves on only once paid. */
export declare function dueMonth(nextBillingDate: string): string;
/**
 * One month of a monthly plan: a one-off amount for that month, else the
 * student's own monthly amount, else the class price less the every-month
 * class discount. Amounts set by hand replace the discounted price.
 */
export declare function pickMonthAmount(input: {
    classPriceMinor: number;
    studentAmountMinor: number | null | undefined;
    studentNote?: string | null;
    oneOff?: {
        amount_minor: number;
        note: string | null;
    } | null;
    classDiscountMinor?: number | null;
}): MonthAmount;
//# sourceMappingURL=classCharge.d.ts.map