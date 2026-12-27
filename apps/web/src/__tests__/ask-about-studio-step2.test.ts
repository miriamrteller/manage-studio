import { describe, expect, it } from 'vitest';
import { lookupPeriodRange, lookupsFor, matchClasses, STUDIO_LOOKUPS } from '@shared/studioLookups';

/**
 * "Ask OpalSwift about your studio", step 2 (owner yes, 24 Dec 2026): finding the class a
 * question names, the days a period covers, and only the lookups that fit the studio.
 */
const classes = [
  { id: 'c1', name: 'Ballet', day_of_week: 2 },
  { id: 'c2', name: 'Ballet', day_of_week: 4 },
  { id: 'c3', name: 'Jazz juniors', day_of_week: 2 },
  { id: 'c4', name: 'בלט מתחילות', day_of_week: 2 },
  { id: 'c5', name: 'Pilates Sunday', day_of_week: null },
];

describe('matchClasses', () => {
  it('a weekday and a name find the one class', () => {
    expect(matchClasses('Tuesday ballet', classes)).toEqual(['c1']);
    expect(matchClasses('the Thursdays ballet class', classes)).toEqual(['c2']);
  });
  it('a name on its own can fit more than one class, so the app asks which', () => {
    expect(matchClasses('ballet', classes)).toEqual(['c1', 'c2']);
  });
  it('a weekday on its own finds that day’s classes', () => {
    expect(matchClasses('Tuesday', classes)).toEqual(['c1', 'c3', 'c4']);
  });
  it('Hebrew with prefix letters and a small typo', () => {
    expect(matchClasses('הבלט של יום שלישי', classes)).toEqual(['c4']);
    expect(matchClasses('בשלישי בלט', classes)).toEqual(['c4']);
    expect(matchClasses('jaz', classes)).toEqual([]);
    expect(matchClasses('juniorz', classes)).toEqual(['c3']);
  });
  it('a day written in the class name counts', () => {
    expect(matchClasses('Sunday pilates', classes)).toEqual(['c5']);
  });
  it('no words, or nothing that fits: no class (the app lists them all)', () => {
    expect(matchClasses('', classes)).toEqual([]);
    expect(matchClasses('salsa', classes)).toEqual([]);
  });
});

describe('lookupPeriodRange', () => {
  // Wednesday 30 Dec 2026, 23:30 UTC is already Thursday 31 Dec in Israel.
  const late = new Date('2026-12-30T23:30:00Z');
  const wed = new Date('2026-12-30T10:00:00Z');
  it('days are counted in Israel time', () => {
    expect(lookupPeriodRange('today', late)).toEqual({ startDate: '2026-12-31', endDate: '2026-12-31' });
    expect(lookupPeriodRange('tomorrow', late)).toEqual({ startDate: '2027-01-01', endDate: '2027-01-01' });
  });
  it('weeks run Sunday to Saturday', () => {
    expect(lookupPeriodRange('this_week', wed)).toEqual({ startDate: '2026-12-27', endDate: '2027-01-02' });
    expect(lookupPeriodRange('next_week', wed)).toEqual({ startDate: '2027-01-03', endDate: '2027-01-09' });
  });
  it('months, across the year end', () => {
    expect(lookupPeriodRange('this_month', wed)).toEqual({ startDate: '2026-12-01', endDate: '2026-12-31' });
    expect(lookupPeriodRange('last_month', wed)).toEqual({ startDate: '2026-11-01', endDate: '2026-11-30' });
    expect(lookupPeriodRange('next_month', wed)).toEqual({ startDate: '2027-01-01', endDate: '2027-01-31' });
  });
});

describe('lookupsFor', () => {
  const none = { classes: false, classCards: false, appointments: false, projects: false };
  it('money lookups fit every studio', () => {
    expect(lookupsFor(none)).toEqual(['person_money', 'who_owes', 'income', 'contact']);
  });
  it('class lookups only with classes, class cards only when they are on', () => {
    expect(lookupsFor({ ...none, classes: true })).toContain('class_register');
    expect(lookupsFor({ ...none, classes: true })).not.toContain('class_card');
    expect(lookupsFor({ ...none, classes: true, classCards: true })).toContain('class_card');
  });
  it('projects and appointments', () => {
    const projects = lookupsFor({ ...none, projects: true });
    expect(projects).toEqual(expect.arrayContaining(['person_projects', 'quotes_waiting', 'booked', 'next_booking']));
    expect(projects).not.toContain('missed');
    expect(lookupsFor({ ...none, appointments: true })).toContain('missed');
  });
  it('everything on offers every lookup', () => {
    expect(lookupsFor({ classes: true, classCards: true, appointments: true, projects: true })).toEqual([...STUDIO_LOOKUPS]);
  });
});
