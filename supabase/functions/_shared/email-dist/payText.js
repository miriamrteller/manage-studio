/* @ts-self-types="./payText.d.ts" */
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
import { cleanOwnWays, ownWayMethod, payPalMeName, payPalMeText } from './paymentMethods.js';
const clean = (s) => s?.trim() || null;
const same = (a, b) => a.replace(/\s+/g, ' ').toLowerCase() === b.replace(/\s+/g, ' ').toLowerCase();
export function payWayLines(ways) {
    if (!ways)
        return [];
    const out = [];
    if (ways.accepts_bit && clean(ways.bit_phone))
        out.push({ method: 'bit', text: clean(ways.bit_phone) });
    const paypal = ways.accepts_paypal ? payPalMeName(ways.paypal_me) : null;
    if (paypal)
        out.push({ method: 'paypal', text: payPalMeText(paypal) });
    if (ways.accepts_bank)
        out.push({ method: 'bank', text: clean(ways.bank_details) });
    if (ways.accepts_cash)
        out.push({ method: 'cash', text: clean(ways.cash_instructions) });
    if (ways.accepts_cheque)
        out.push({ method: 'cheque', text: clean(ways.cheque_instructions) });
    if (ways.accepts_own) {
        for (const own of cleanOwnWays(ways.own_ways))
            out.push({ method: ownWayMethod(own.id), text: own.details, name: own.name });
    }
    return out;
}
export function studioPayText(input) {
    const ways = payWayLines(input.ways);
    const own = clean(input.ownWords);
    const repeats = own !== null && ways.some((w) => w.text !== null && same(w.text, own));
    const hidden = input.choice === 'ways' && ways.length > 0;
    return { ways, ownWords: own && !repeats && !hidden ? own : null };
}
/** Should Settings ask the studio which text clients see? Only while both say something. */
export function studioShouldPickPayText(input) {
    if (input.choice === 'ways' || input.choice === 'both')
        return false;
    const { ways, ownWords } = studioPayText(input);
    return ownWords !== null && ways.some((w) => w.text !== null);
}
