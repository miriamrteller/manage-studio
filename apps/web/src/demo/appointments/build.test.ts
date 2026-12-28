import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { studioDate, studioDayStart } from '@shared/studioTime';
import * as beauty from './seed';
import * as therapist from '../therapist/seed';
import * as trainer from '../trainer/seed';

const STUDIOS = [
  ['beauty', beauty],
  ['therapist', therapist],
  ['trainer', trainer],
] as const;

// The example data is relative to today, so it must hold on every day of the week.
const WEEK = ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];

describe.each(STUDIOS)('the %s example studio', (_name, studio) => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it.each(WEEK)('opened on %s: every booking is inside opening hours and none overlap', (day) => {
    vi.setSystemTime(new Date(`${day}T09:00:00Z`));
    const seed = studio.buildSeed();
    const minutes = (time: unknown) => {
      const [h, m] = String(time).split(':').map(Number);
      return h * 60 + m;
    };
    const bookings = seed.engagements
      .map((e) => ({ from: Date.parse(String(e.booked_starts_at)), to: Date.parse(String(e.booked_ends_at)) }))
      .sort((a, b) => a.from - b.from);
    bookings.forEach((b, i) => {
      const date = studioDate(new Date(b.from));
      const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
      const open = seed.tenant_scheduling_hours.find((h) => h.day_of_week === dow);
      expect(open, `${date} is a working day`).toBeTruthy();
      const midnight = Date.parse(studioDayStart(date));
      expect((b.from - midnight) / 60_000, date).toBeGreaterThanOrEqual(minutes(open!.start_time));
      expect((b.to - midnight) / 60_000, date).toBeLessThanOrEqual(minutes(open!.end_time));
      if (i > 0) expect(b.from, `${date} overlaps the booking before`).toBeGreaterThanOrEqual(bookings[i - 1].to);
    });
  });

  it('has money owed, money in, and a signed-in client with a booking to come', () => {
    const seed = studio.buildSeed();
    const past = seed.engagements.filter((e) => Date.parse(String(e.booked_starts_at)) < Date.now());
    expect(past.some((e) => e.status === 'pending_payment')).toBe(true);
    expect(seed.payments.length).toBeGreaterThan(5);
    const client = seed.people.find((p) => p.email === studio.DEMO_CLIENT.email)!;
    expect(seed.engagements.some((e) => e.person_id === client.id && Date.parse(String(e.booked_starts_at)) > Date.now())).toBe(true);
  });
});

it("the therapist example keeps nothing about a client's health", () => {
  for (const p of therapist.buildSeed().people) {
    expect(p.medical_notes).toBeNull();
    expect(p.allergies).toBeNull();
  }
});
