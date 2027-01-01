/**
 * One rule for "this booking has taken its time" (workflow audit, 24 Dec 2026): the booking page's
 * free times and the reminder the day before counted unpaid bookings, but Google Calendar only took
 * paid ones, so a studio paid on the day never saw those bookings in its calendar. The list now
 * lives once, in packages/shared/src/bookingCalendar.ts. SQL can't import it, so this test checks
 * that the latest definition of each SQL rule names exactly the same statuses.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOKING_HOLDS_TIME_STATUSES, bookingCalendarTitle, bookingHoldsTime } from '@shared/bookingCalendar';

const ROOT = join(__dirname, '../../../..');
const MIGRATIONS = join(ROOT, 'supabase/migrations');

/** The body of the newest migration that (re)defines this SQL function. */
function latestDefinition(fn: string): string {
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files.reverse()) {
    const sql = readFileSync(join(MIGRATIONS, f), 'utf8');
    const at = sql.search(new RegExp(`FUNCTION\\s+(public\\.)?${fn}\\s*\\(`, 'i'));
    if (at >= 0) return sql.slice(at, sql.indexOf('$$;', sql.indexOf('$$', at) + 2));
  }
  throw new Error(`${fn} not found`);
}

/** Every status list written as e.status IN (...) in that body. */
function statusLists(body: string): string[][] {
  return [...body.matchAll(/e\.status\s+IN\s*\(([^)]*)\)/gi)].map((m) =>
    [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]).sort(),
  );
}

describe('a booking takes its time by one rule', () => {
  const expected = [...BOOKING_HOLDS_TIME_STATUSES].sort();

  it('the booking page reads the same rule as moving a booking', () => {
    expect(latestDefinition('get_available_slots')).toMatch(/get_available_slots_moving\(/);
  });

  // get_available_slots reads get_available_slots_moving (1 Jan 2027), where the statuses are.
  for (const fn of ['get_available_slots_moving', 'list_due_appointment_reminders']) {
    it(`${fn} counts the same statuses as Google Calendar`, () => {
      const lists = statusLists(latestDefinition(fn));
      expect(lists.length).toBeGreaterThan(0);
      for (const list of lists) expect(list).toEqual(expected);
    });
  }

  it('an unpaid booking is in the calendar, marked until it is paid', () => {
    expect(bookingHoldsTime('pending_payment')).toBe(true);
    expect(bookingHoldsTime('cancelled')).toBe(false);
    expect(bookingCalendarTitle('en', { offeringName: 'Facial', personName: 'Dana', status: 'pending_payment' })).toBe(
      'Facial — Dana (not paid yet)',
    );
    expect(bookingCalendarTitle('en', { offeringName: 'Facial', personName: 'Dana', status: 'active' })).toBe('Facial — Dana');
    expect(bookingCalendarTitle('he', { offeringName: 'טיפול פנים', personName: null, status: 'pending_payment' })).toBe(
      'טיפול פנים (עוד לא שולם)',
    );
  });
});
