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

export function bookingPrefillHash(prefill: Partial<BookingPrefill>): string {
  const params = new URLSearchParams();
  for (const key of ['name', 'email', 'code'] as const) {
    const value = prefill[key]?.trim();
    if (value) params.set(key, value);
  }
  const text = params.toString();
  return text ? `#${text}` : '';
}
