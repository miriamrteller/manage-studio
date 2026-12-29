/**
 * A booking link made for one person: /book/<package>#name=…&email=…&code=…  The details sit after
 * the #, so they never reach a server or a log. Used by OpalSwift's own links (the set-up call from
 * a studio's home page, a founder place, "Let them book again free"); everything stays editable.
 */
export interface BookingPrefill {
  name: string;
  email: string;
  code: string;
}

export function readBookingPrefill(hash: string): BookingPrefill {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const read = (key: string, max: number) => (params.get(key) ?? '').trim().slice(0, max);
  return { name: read('name', 120), email: read('email', 254), code: read('code', 40) };
}

export function bookingLinkPath(offeringId: string, prefill: Partial<BookingPrefill> = {}): string {
  const params = new URLSearchParams();
  for (const key of ['name', 'email', 'code'] as const) {
    const value = prefill[key]?.trim();
    if (value) params.set(key, value);
  }
  const hash = params.toString();
  return `/book/${encodeURIComponent(offeringId)}${hash ? `#${hash}` : ''}`;
}

/** Letters and digits nobody mixes up (no O/0, I/1/L), for codes people may type. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** "FREE-7K2M9Q": a code that can't be guessed from another one. */
export function newBookingCode(prefix: string, random: (max: number) => number, length = 6): string {
  let tail = '';
  for (let i = 0; i < length; i++) tail += CODE_LETTERS[random(CODE_LETTERS.length)];
  return `${prefix}-${tail}`;
}
