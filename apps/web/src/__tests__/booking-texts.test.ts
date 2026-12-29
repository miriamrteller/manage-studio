/** The words, links and codes behind "more for bookings" (owner, 29 Dec 2026): one rule for the app and the server. */
import { describe, it, expect } from 'vitest';
import { bookingAnswerAt, bookingAnswerIn, bookingQuestionIn, packageLineIn, packageNameIn, parseBookingTexts, videoLinkToSave } from '@shared/bookingTexts';
import { bookingLinkPath, newBookingCode, readBookingPrefill } from '@shared/bookingLink';
import { couponIsFree } from '@shared/freeCoupon';
import { EMPTY_PACKAGE_BOOKING, packageBookingToForm, packageTextsFromForm } from '@/features/scheduling/components/PackageBookingFields';
import { couponToRow, DEFAULT_COUPON_INPUT } from '@/features/settings/lib/classDiscounts';

const TEXTS = {
  name: { en: 'Set-up call', he: 'שיחת הקמה' },
  question: { en: 'What first?' },
  answers: [{ en: 'A class', he: 'חוג' }, { en: 'Clients' }],
};

describe('words per language', () => {
  it("reads the reader's language and falls back to one that has the words", () => {
    expect(packageNameIn({ name: 'Call', booking_texts: TEXTS }, 'he')).toBe('שיחת הקמה');
    expect(packageNameIn({ name: 'Call', booking_texts: null }, 'he')).toBe('Call');
    expect(bookingQuestionIn(TEXTS, 'he')).toEqual({ question: 'What first?', answers: ['חוג', 'Clients'] });
    expect(packageLineIn(TEXTS, 'about', 'en')).toBe('');
  });

  it('asks nothing without both a question and answers, and ignores anything odd', () => {
    expect(bookingQuestionIn({ question: { en: 'What?' } }, 'en')).toBeNull();
    expect(parseBookingTexts({ name: 'x', answers: ['a', {}], question: { en: '  ' }, other: 1 })).toEqual({});
  });

  it('keeps the picked answer as it read then; a place that is not in the list is no answer', () => {
    const kept = bookingAnswerAt(TEXTS, 0);
    expect(bookingAnswerIn(kept, 'he')).toEqual({ question: 'What first?', answer: 'חוג' });
    for (const bad of [2, -1, 0.5, '0', null]) expect(bookingAnswerAt(TEXTS, bad)).toBeNull();
  });

  it('the form gives back what was saved, with matching lines, and nothing when all is empty', () => {
    expect(packageTextsFromForm(packageBookingToForm({ booking_texts: TEXTS }))).toEqual(TEXTS);
    expect(packageTextsFromForm(EMPTY_PACKAGE_BOOKING)).toBeNull();
  });
});

describe('links and codes', () => {
  it('a video link is https, or refused', () => {
    expect(videoLinkToSave('meet.example.test/abc')).toBe('https://meet.example.test/abc');
    expect(videoLinkToSave('http://meet.example.test/abc')).toBe('https://meet.example.test/abc');
    for (const bad of ['', 'hello', 'javascript:alert(1)', 'https://user@meet.example.test/']) expect(videoLinkToSave(bad)).toBeNull();
  });

  it('a link for one person keeps their details after the #, and reads back the same', () => {
    const link = bookingLinkPath('o-1', { email: 'dana@example.test', code: 'FREE-AB12CD' });
    expect(link.split('#')[0]).toBe('/book/o-1');
    expect(readBookingPrefill(link.slice(link.indexOf('#')))).toEqual({ name: '', email: 'dana@example.test', code: 'FREE-AB12CD' });
    expect(bookingLinkPath('o-1')).toBe('/book/o-1');
  });

  it('codes use letters nobody mixes up', () => {
    let n = 0;
    expect(newBookingCode('FREE', (max) => n++ % max)).toBe('FREE-ABCDEF');
    expect(newBookingCode('FREE', (max) => max - 1)).not.toMatch(/-.*[O0I1L]/);
  });

  it('free is 100 percent, and only the Free choice makes it', () => {
    const free = couponToRow({ ...DEFAULT_COUPON_INPUT, code: 'free', unit: 'free', value: '' });
    expect(free.ok && couponIsFree(free.row)).toBe(true);
    expect(couponIsFree({ unit: 'amount', value: 100 })).toBe(false);
    expect(couponToRow({ ...DEFAULT_COUPON_INPUT, code: 'free', value: '100' })).toEqual({ ok: false, invalid: ['value'] });
  });
});
