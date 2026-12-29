/**
 * "How to pay" written once (easy to find, step 6; owner rule 24 Dec 2026: one record,
 * shown wherever it belongs).
 *
 * A studio that takes payment directly can describe it in two places: the ways it takes
 * (tenant_pay_ways: Bit, bank transfer, cash, cheque, each with its own text) and its older
 * free text (tenants.offline_payment_instructions, "the studio's own words"). Every place a
 * client reads how to pay (emails, reminders, the enrolment page) asks this one rule, so:
 *  - the ways come first, each once;
 *  - the studio's own words follow, unless the studio chose "Just the ways to pay"
 *    (offline_instructions_choice = 'ways') or the words repeat a way's text;
 *  - until the studio picks, nothing it wrote is hidden.
 */
import { type PayDirectMethod } from './paymentMethods.js';
export type OwnWordsChoice = 'ways' | 'both';
export interface PayWayTexts {
    accepts_bit?: boolean | null;
    bit_phone?: string | null;
    accepts_paypal?: boolean | null;
    paypal_me?: string | null;
    accepts_bank?: boolean | null;
    bank_details?: string | null;
    accepts_cash?: boolean | null;
    cash_instructions?: string | null;
    accepts_cheque?: boolean | null;
    cheque_instructions?: string | null;
    accepts_own?: boolean | null;
    own_ways?: unknown;
}
export interface PayWayLine {
    method: PayDirectMethod;
    text: string | null;
    /** A studio's own way only: the name it gave it ("Zelle"). */
    name?: string;
}
export interface StudioPayText {
    ways: PayWayLine[];
    /** The studio's own words, when they should still be shown. */
    ownWords: string | null;
}
export declare function payWayLines(ways: PayWayTexts | null | undefined): PayWayLine[];
export declare function studioPayText(input: {
    ownWords: string | null | undefined;
    choice: OwnWordsChoice | string | null | undefined;
    ways: PayWayTexts | null | undefined;
}): StudioPayText;
/** Should Settings ask the studio which text clients see? Only while both say something. */
export declare function studioShouldPickPayText(input: {
    ownWords: string | null | undefined;
    choice: OwnWordsChoice | string | null | undefined;
    ways: PayWayTexts | null | undefined;
}): boolean;
//# sourceMappingURL=payText.d.ts.map