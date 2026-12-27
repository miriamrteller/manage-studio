/**
 * Workflow audit (24 Dec 2026): Send quote started on the studio's first package, so an enquiry
 * for a family session opened on a ₪4,800 bar mitzvah, and the lead's "Family session" showed as
 * "Interested in —". Now the package comes from what the enquiry said, or none is chosen.
 */
import { describe, it, expect } from 'vitest';
import { leadInterestText, type StoredAnswer } from '@shared/leadForm';
import { suggestPackage } from '../features/jobs/lib/suggestPackage';

const packages = [
  { id: 'bar', name: 'Bar Mitzvah: Full Evening' },
  { id: 'event', name: 'Event Coverage (2 hours)' },
  { id: 'family', name: 'Family Session' },
];

const choice = (en: string, he: string): StoredAnswer =>
  ({ label: { en: 'Type of event', he: 'סוג האירוע' }, value: en.toLowerCase(), display: [{ en, he }] }) as unknown as StoredAnswer;

describe('Send quote picks the package the enquiry asked about', () => {
  it('the package the enquiry named comes first', () => {
    expect(suggestPackage(packages, { offeringId: 'event', texts: ['Family session'] })).toBe('event');
  });

  it('one package whose name matches what they said', () => {
    expect(suggestPackage(packages, { texts: ['Family session'] })).toBe('family');
    expect(suggestPackage(packages, { texts: ['A family session in the park, please!'] })).toBe('family');
  });

  it('never the first package by default, and never a guess between several', () => {
    expect(suggestPackage(packages, { texts: ['Wedding'] })).toBeNull();
    expect(suggestPackage(packages, { texts: [] })).toBeNull();
    expect(suggestPackage([...packages, { id: 'family2', name: 'Family Session Plus' }], { texts: ['family session plus'] })).toBeNull();
  });

  it('a studio with one package gets it', () => {
    expect(suggestPackage([packages[2]], { texts: [] })).toBe('family');
  });
});

describe('what a lead is interested in', () => {
  it('what they typed, else their answer to "Type of event"', () => {
    expect(leadInterestText({ interest: 'Outdoor family session', answers: {} }, 'en')).toBe('Outdoor family session');
    expect(leadInterestText({ interest: null, answers: { event_type: choice('Family session', 'צילומי משפחה') } }, 'en')).toBe('Family session');
    expect(leadInterestText({ interest: null, answers: { event_type: choice('Family session', 'צילומי משפחה') } }, 'he')).toBe('צילומי משפחה');
    expect(leadInterestText({ interest: '  ', answers: {} }, 'en')).toBeNull();
  });
});
