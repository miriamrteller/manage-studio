/* @ts-self-types="./bookingLink.d.ts" */
export function readBookingPrefill(hash) {
    const params = new URLSearchParams(hash.replace(/^#/, ''));
    const read = (key, max) => (params.get(key) ?? '').trim().slice(0, max);
    return { name: read('name', 120), email: read('email', 254), code: read('code', 40) };
}
export function bookingLinkPath(offeringId, prefill = {}) {
    const params = new URLSearchParams();
    for (const key of ['name', 'email', 'code']) {
        const value = prefill[key]?.trim();
        if (value)
            params.set(key, value);
    }
    const hash = params.toString();
    return `/book/${encodeURIComponent(offeringId)}${hash ? `#${hash}` : ''}`;
}
/** Letters and digits nobody mixes up (no O/0, I/1/L), for codes people may type. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** "FREE-7K2M9Q": a code that can't be guessed from another one. */
export function newBookingCode(prefix, random, length = 6) {
    let tail = '';
    for (let i = 0; i < length; i++)
        tail += CODE_LETTERS[random(CODE_LETTERS.length)];
    return `${prefix}-${tail}`;
}
