import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { DEFAULT_CURRENCY } from '@shared/currency';

const n = z.coerce.number().catch(0);

/** One day's figures for a studio (studio_daily_stats.stats). */
export const StudioDayStatsSchema = z.object({
  currency: z.string().catch(DEFAULT_CURRENCY),
  students_enrolled: n,
  new_enrolments_7d: n,
  new_leads_7d: n,
  leads_joined_month: n,
  bookings_next_7d: n,
  paid_month_minor: n,
  paid_last_month_minor: n,
});
export type StudioDayStats = z.infer<typeof StudioDayStatsSchema>;

export const StudioWeekGlanceSchema = z.object({
  stat_date: z.string(),
  computed_at: z.string(),
  today: StudioDayStatsSchema,
  /** The same figures 7 days ago; null until the daily read has run for a week. */
  week_ago: StudioDayStatsSchema.nullable().catch(null),
});
export type StudioWeekGlance = z.infer<typeof StudioWeekGlanceSchema>;

/**
 * Home "Your studio this week" (owner, 17 Dec 2026). The figures come from a daily read for
 * every studio (06:00 Israel); the first open of the day makes them if the read hasn't yet.
 */
export async function getStudioWeekGlance(): Promise<StudioWeekGlance> {
  const { data, error } = await supabase.rpc('get_studio_week_glance');
  if (error) throw error;
  return StudioWeekGlanceSchema.parse(data);
}
