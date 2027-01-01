/**
 * The booking link in the founder invitation (owner, 1 Jan 2027: "put the appointment link in the
 * automatic founder email"): their own email and free code filled in, and only when the call can be
 * booked, so nobody gets a link to a page with no times. EN + HE.
 */
import { describe, expect, it } from 'vitest';
import { buildFounderInvitation, founderCallLink } from '@shared/founderInvitation';

const place = { email: 'dana@example.test', code: 'FOUNDER-7K2M9Q' };
const open = { id: 'call-1', online_booking: true, booking_closed: false };
const LINK = 'https://hq.example.test/book/call-1#email=dana%40example.test&code=FOUNDER-7K2M9Q';

const email = (callUrl: string | null, freeCall = true, callMinutes: number | null = null) =>
  buildFounderInvitation({
    code: place.code, monthlyAgorot: 9_900, freeCall, callUrl, callMinutes, lastDay: '2027-01-14',
    signUpUrl: 'https://app.example.test/create-studio?offer=FOUNDER-7K2M9Q', senderDetails: 'OpalSwift', unsubscribeUrl: '#',
  });

describe('founder call link', () => {
  it('goes to the call with their email and code filled in', () => {
    expect(founderCallLink('https://hq.example.test/', open, place)).toBe(LINK);
  });

  it('is left out when no call is chosen, it is not bookable online, or booking has closed', () => {
    expect(founderCallLink('https://hq.example.test', null, place)).toBeNull();
    expect(founderCallLink('https://hq.example.test', { ...open, online_booking: false }, place)).toBeNull();
    expect(founderCallLink('https://hq.example.test', { ...open, booking_closed: true }, place)).toBeNull();
  });

  it('the email offers it in both languages, and only with a free call', () => {
    const withLink = email(LINK);
    expect(withLink.text).toContain(`Book my free call: ${LINK}`);
    expect(withLink.text).toContain(`לקבוע את השיחה שלי: ${LINK}`);
    expect(withLink.html).toContain(LINK.replace('&', '&amp;'));
    expect(email(null).text).not.toContain('Book my free call');
    expect(email(LINK, false).text).not.toContain('/book/');
  });

  // The email and the HQ package can't disagree about the length (1 Jan 2027).
  it("says the call's own length, in both languages, and no length when it is unknown", () => {
    const fifteen = email(LINK, true, 15).text;
    expect(fifteen).toContain('A free 15-minute set-up call.');
    expect(fifteen).toContain('שיחת הקמה של 15 דקות, בחינם.');
    expect(fifteen).not.toContain('20-minute');
    const unknown = email(null, true, null).text;
    expect(unknown).toContain('A free set-up call.');
    expect(unknown).toContain('שיחת הקמה בחינם.');
    expect(unknown).not.toMatch(/\d+-minute|\d+ דקות/);
  });
});
