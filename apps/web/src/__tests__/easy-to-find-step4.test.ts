/**
 * Easy-to-find audit, step 4 (owner yes 24 Dec 2026): Home shows today and the next 3 days,
 * from the same events as the Diary.
 */
import { describe, it, expect } from 'vitest';
import { eventsByDay } from '@/features/admin-dashboard/components/ComingUp';
import type { ScheduleEvent } from '@/features/scheduling/types';

const ev = (id: string, starts_at: string): ScheduleEvent => ({
  id, event_type: 'appointment', title: id, starts_at, ends_at: starts_at,
});

describe('Home: today and the next 3 days', () => {
  it('groups by studio day in time order and leaves out empty days and days past the 4th', () => {
    const events = [
      ev('late', '2026-12-24T16:00:00Z'),
      ev('early', '2026-12-24T07:00:00Z'),
      ev('sat', '2026-12-26T09:00:00Z'),
      ev('too-far', '2026-12-28T09:00:00Z'),
    ];
    const days = eventsByDay(events, '2026-12-24');
    expect(days.map((d) => d.day)).toEqual(['2026-12-24', '2026-12-26']);
    expect(days[0].events.map((e) => e.id)).toEqual(['early', 'late']);
  });

  it('uses the studio date: 23:30 UTC on the 23rd is the 24th in Israel', () => {
    expect(eventsByDay([ev('x', '2026-12-23T23:30:00Z')], '2026-12-24').map((d) => d.day)).toEqual(['2026-12-24']);
  });
});
