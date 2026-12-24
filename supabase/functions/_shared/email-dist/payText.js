/* @ts-self-types="./payText.d.ts" */
const clean = (s) => s?.trim() || null;
const same = (a, b) => a.replace(/\s+/g, ' ').toLowerCase() === b.replace(/\s+/g, ' ').toLowerCase();
export function payWayLines(ways) {
    if (!ways)
        return [];
    const out = [];
    if (ways.accepts_bit && clean(ways.bit_phone))
        out.push({ method: 'bit', text: clean(ways.bit_phone) });
    if (ways.accepts_bank)
        out.push({ method: 'bank', text: clean(ways.bank_details) });
    if (ways.accepts_cash)
        out.push({ method: 'cash', text: clean(ways.cash_instructions) });
    if (ways.accepts_cheque)
        out.push({ method: 'cheque', text: clean(ways.cheque_instructions) });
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
