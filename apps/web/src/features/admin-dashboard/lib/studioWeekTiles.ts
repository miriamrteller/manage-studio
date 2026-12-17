import type { WorkModes } from '@/features/settings/lib/workModes';
import type { StudioDayStats, StudioWeekGlance } from '../services/studioWeekService';

export type TileKey =
  | 'students_enrolled'
  | 'new_enrolments'
  | 'new_leads'
  | 'leads_joined'
  | 'bookings_next_7d'
  | 'paid_month';

/** What the line under the number says. */
export type TileNote =
  | { kind: 'change'; diff: number }
  | { kind: 'last_week'; count: number; diff: number }
  | { kind: 'this_month' }
  | { kind: 'last_month'; amountMinor: number }
  | { kind: 'none' };

export interface StudioWeekTile {
  key: TileKey;
  /** A count, or money in minor units when `money` is true. */
  value: number;
  money?: boolean;
  note: TileNote;
  to: string;
}

/**
 * The tiles for this studio, from what it uses (work modes), never its business type:
 * class figures only with Classes on, bookings only with Projects or Appointments on.
 * Enquiries and money are for every studio (Leads and Finance are in every menu).
 * "On last week" needs last week's row; until the daily read has a week behind it the
 * line is left out rather than guessed.
 */
export function studioWeekTiles(glance: StudioWeekGlance, modes: WorkModes): StudioWeekTile[] {
  const now = glance.today;
  const before: StudioDayStats | null = glance.week_ago;
  const tiles: StudioWeekTile[] = [];

  if (modes.classes) {
    tiles.push({
      key: 'students_enrolled',
      value: now.students_enrolled,
      note: before ? { kind: 'change', diff: now.students_enrolled - before.students_enrolled } : { kind: 'none' },
      to: '/admin/people',
    });
    tiles.push({
      key: 'new_enrolments',
      value: now.new_enrolments_7d,
      note: before
        ? { kind: 'last_week', count: before.new_enrolments_7d, diff: now.new_enrolments_7d - before.new_enrolments_7d }
        : { kind: 'none' },
      to: '/admin/people',
    });
  }

  tiles.push({
    key: 'new_leads',
    value: now.new_leads_7d,
    note: before
      ? { kind: 'last_week', count: before.new_leads_7d, diff: now.new_leads_7d - before.new_leads_7d }
      : { kind: 'none' },
    to: '/admin/leads',
  });
  tiles.push({ key: 'leads_joined', value: now.leads_joined_month, note: { kind: 'this_month' }, to: '/admin/leads' });

  if (modes.projects || modes.appointments) {
    tiles.push({
      key: 'bookings_next_7d',
      value: now.bookings_next_7d,
      note: { kind: 'none' },
      to: modes.projects ? '/admin/projects' : '/admin/bookings/diary',
    });
  }

  tiles.push({
    key: 'paid_month',
    value: now.paid_month_minor,
    money: true,
    // A part month against a whole month: shown plainly, without an up/down arrow.
    note: { kind: 'last_month', amountMinor: now.paid_last_month_minor },
    to: '/admin/finance',
  });

  return tiles;
}
