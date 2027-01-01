/**
 * The free times for one package over a run of days: the studio's own free times
 * (get_available_slots), without Israeli holidays, then without the times the studio's Google
 * Calendar is busy when it is connected. get-available-slots (the Book page) and change-booking
 * (moving a booking, which leaves that booking itself out) both use it, so the two offer the same.
 *
 * Holidays (DL-HOLIDAY-001): an `offering_sessions` row for a date is an admin override and
 * re-opens that date. Dates are Israel civil dates, as the RPC makes its times in Asia/Jerusalem.
 *
 * Google (owner, 11 Nov 2026: nothing blocks booking or payment): if free/busy fails after one
 * retry, the studio's own free times stay and `freebusy_unavailable` is true.
 */
import type { createServiceClient } from "./edge-runtime/supabase.ts";
import { freeBusy, getValidAccessToken } from "./google-calendar.ts";
import type { BusyInterval } from "./email-dist/calendar.js";
import { filterHolidayDates } from "./email-dist/lib/holidays.js";

export interface Slot {
  starts_at: string;
  ends_at: string;
}

/** Max inclusive days per request: covers a FullCalendar month grid and a little more. */
export const MAX_RANGE_DAYS = 62;

function parseIsoDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Every date from start to end (YYYY-MM-DD, inclusive), or null if the range is wrong or too long. */
export function eachIsoDate(start: string, end: string): string[] | null {
  const startDate = parseIsoDate(start);
  const endDate = parseIsoDate(end);
  if (!startDate || !endDate || endDate < startDate) return null;
  const days = Math.round((endDate.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000)) + 1;
  if (days > MAX_RANGE_DAYS) return null;
  const out: string[] = [];
  for (let i = 0; i < days; i += 1) {
    const d = new Date(startDate);
    d.setUTCDate(d.getUTCDate() + i);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

function overlaps(slot: Slot, busy: BusyInterval): boolean {
  return new Date(slot.starts_at) < new Date(busy.end) && new Date(slot.ends_at) > new Date(busy.start);
}

/**
 * `movingEngagementId`: work the times out as if this booking weren't there (change-booking only,
 * after it has checked the caller may change that booking). A failed read throws.
 */
export async function availableSlots(
  service: ReturnType<typeof createServiceClient>,
  p: { subdomain: string; offeringId: string; dates: string[]; movingEngagementId?: string | null },
): Promise<{ slots: Slot[]; freebusy_unavailable?: true }> {
  const { data: overrideRows, error: overrideError } = await service
    .from("offering_sessions")
    .select("session_date")
    .eq("offering_id", p.offeringId)
    .in("session_date", p.dates);
  if (overrideError) throw overrideError;

  const overrideDates = (overrideRows ?? []).map(
    (row: { session_date: string }) => String(row.session_date).slice(0, 10),
  );
  const dates = filterHolidayDates(p.dates, overrideDates);
  if (dates.length === 0) return { slots: [] };

  const dayResults = await Promise.all(
    dates.map((date) =>
      p.movingEngagementId
        ? service.rpc("get_available_slots_moving", {
          p_subdomain: p.subdomain,
          p_offering_id: p.offeringId,
          p_date: date,
          p_moving: p.movingEngagementId,
        })
        : service.rpc("get_available_slots", {
          p_subdomain: p.subdomain,
          p_offering_id: p.offeringId,
          p_date: date,
        })
    ),
  );
  for (const { error } of dayResults) {
    if (error) throw error;
  }

  const slots = dayResults.flatMap(({ data }) => (data ?? []) as Slot[]);
  slots.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  if (slots.length === 0) return { slots: [] };

  // The tenant, to look up its Google connection.
  const { data: tenant } = await service
    .from("tenants")
    .select("id")
    .eq("subdomain", p.subdomain)
    .maybeSingle();
  if (!tenant?.id) return { slots };

  let conn = null;
  try {
    conn = await getValidAccessToken(service, tenant.id as string);
  } catch (e) {
    console.error("[available-slots] token error", String(e));
    conn = null;
  }
  if (!conn) return { slots };

  const timeMin = slots[0].starts_at;
  const timeMax = slots[slots.length - 1].ends_at;

  let busy: BusyInterval[] | null = null;
  for (let attempt = 0; attempt < 2 && busy === null; attempt++) {
    try {
      busy = await freeBusy(conn, timeMin, timeMax);
    } catch (e) {
      console.error(`[available-slots] freebusy attempt ${attempt + 1} failed`, String(e));
      busy = null;
    }
  }

  if (busy === null) {
    // Google can't be checked: keep the studio's own free times so booking never stops.
    return { slots, freebusy_unavailable: true };
  }

  return { slots: slots.filter((s) => !busy!.some((b) => overlaps(s, b))) };
}
