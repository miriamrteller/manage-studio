import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { syncBookingEventDelete, syncBookingEventInsert } from "./sync-booking-event.ts";
import { BOOKING_HOLDS_TIME_STATUSES } from "./email-dist/bookingCalendar.js";
import { ENGAGEMENT_STATUSES } from "./email-dist/enrolmentStatuses.js";
import { ALWAYS_EARLY_SUBDOMAINS, isReleaseIdFor } from "./email-dist/releases.js";
import { studioDate } from "./email-dist/studioTime.js";

/** Bookings put in Google Calendar per run, so one busy studio can't slow the run down. */
const BATCH = 25;

/**
 * Every booking that has taken its time goes into the studio's Google Calendar (owner, 24 Dec
 * 2026), however it was made: in the Diary, online, moved, or recorded as paid by hand. Rather
 * than each of those places remembering to do it, this one sweep finds upcoming bookings that
 * take their time and are not in the calendar yet, for studios that connected Google Calendar.
 * Paid ones are still put in straight away by finalise-payment; this catches the rest, and
 * takes out any upcoming booking that no longer takes its time.
 * Best-effort: never throws.
 */
export async function syncWaitingBookings(
  service: SupabaseClient,
  now = new Date(),
): Promise<{ synced: number; removed: number }> {
  try {
    const { data: tenants } = await service
      .from("tenants")
      .select("id, subdomain, early_features")
      .not("google_calendar_refresh_token_enc", "is", null);
    const today = studioDate(now);
    const tenantIds = (tenants ?? [])
      .filter((t) =>
        isReleaseIdFor(
          "calendar_unpaid_bookings",
          today,
          t.early_features === true || ALWAYS_EARLY_SUBDOMAINS.has(String(t.subdomain ?? "").toLowerCase()),
        )
      )
      .map((t) => t.id as string);
    if (tenantIds.length === 0) return { synced: 0, removed: 0 };

    const { data: bookings } = await service
      .from("engagements")
      .select("id, tenant_id")
      .in("tenant_id", tenantIds)
      .in("status", [...BOOKING_HOLDS_TIME_STATUSES])
      .is("google_event_id", null)
      .not("booked_ends_at", "is", null)
      .gt("booked_starts_at", now.toISOString())
      .order("booked_starts_at", { ascending: true })
      .limit(BATCH);
    let synced = 0;
    for (const b of bookings ?? []) {
      await syncBookingEventInsert(service, b.tenant_id as string, b.id as string);
      synced++;
    }

    // The other half of the same rule: an upcoming booking that no longer takes its time
    // (cancelled in any way, including by an unpaid-place reminder run or a form deadline)
    // leaves the calendar, so an unpaid booking never stays there once it's gone.
    const { data: gone } = await service
      .from("engagements")
      .select("id, tenant_id")
      .in("tenant_id", tenantIds)
      .in("status", ENGAGEMENT_STATUSES.filter((st) => !(BOOKING_HOLDS_TIME_STATUSES as readonly string[]).includes(st)))
      .not("google_event_id", "is", null)
      .gt("booked_starts_at", now.toISOString())
      .order("booked_starts_at", { ascending: true })
      .limit(BATCH);
    let removed = 0;
    for (const b of gone ?? []) {
      await syncBookingEventDelete(service, b.tenant_id as string, b.id as string);
      removed++;
    }
    return { synced, removed };
  } catch (e) {
    console.error("[sync-waiting-bookings] failed", String(e));
    return { synced: 0, removed: 0 };
  }
}
