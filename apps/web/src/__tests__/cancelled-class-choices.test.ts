/**
 * Bug (27 Dec 2026): Automatic emails > your own emails offered cancelled classes in "For", and
 * Compose offered cancelled services. The list filtered out 'archived', a status offerings never
 * have. Cancelled ones are now left out, except one already chosen, which still shows, marked as
 * cancelled, so a saved email never looks empty.
 * Run: pnpm -C apps/web test cancelled-class-choices
 */
import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import { choosableOfferings, offeringsForEvent, type OfferingChoice } from '@/features/auto-emails/autoEmailService';

const ballet: OfferingChoice = { id: 'c1', name: 'Ballet', isClass: true, cancelled: false };
const oldClass: OfferingChoice = { id: 'c2', name: 'Old class', isClass: true, cancelled: true };
const oldPackage: OfferingChoice = { id: 'p1', name: 'Old package', isClass: false, cancelled: true };
const all = [ballet, oldClass, oldPackage];

describe('cancelled classes and services are not offered as new choices', () => {
  it('leaves cancelled ones out of the list', () => {
    expect(offeringsForEvent('birthday', all).map((o) => o.id)).toEqual(['c1']);
    expect(offeringsForEvent('booking', all)).toEqual([]);
    expect(choosableOfferings(all).map((o) => o.id)).toEqual(['c1']);
  });

  it('keeps the one already chosen, so a saved email still shows it', () => {
    expect(offeringsForEvent('birthday', all, 'c2').map((o) => o.id)).toEqual(['c1', 'c2']);
    expect(offeringsForEvent('last_visit', all, 'p1').map((o) => o.id)).toEqual(['c1', 'p1']);
  });

  it('marks a kept cancelled choice in both languages', () => {
    expect(en.auto_emails.for_cancelled).toBe('{{name}} (cancelled)');
    expect(he.auto_emails.for_cancelled).toContain('{{name}}');
  });
});
