import { studioWordsOf } from "./email-dist/config/studio-words.js";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { deleteEvent, getValidAccessToken, insertEvent, patchEventSummary } from "./google-calendar.ts";
import { bookingCalendarTitle, bookingHoldsTime } from "./email-dist/bookingCalendar.js";
import { languageOf } from "./email-dist/i18n/languages.js";
import { bookingAnswerIn, packageNameIn } from "./email-dist/bookingTexts.js";

/**
 * Put a booking in the studio's Google Calendar as soon as it takes its time, paid or not
 * (owner, 24 Dec 2026): while unpaid its title says "not paid yet". Called again once it is
 * paid (finalise-payment), it updates the title. Best-effort: connection/API errors are logged,
 * never thrown, so payment finalisation never fails because Google is unavailable. Idempotent via
 * engagements.google_event_id.
 */
export async function syncBookingEventInsert(
  service: SupabaseClient,
  tenantId: string,
  engagementId: string,
): Promise<void> {
  try {
    const { data: eng } = await service
      .from("engagements")
      .select("id, status, booked_starts_at, booked_ends_at, google_event_id, offering_id, person_id, booking_answer")
      .eq("id", engagementId)
      .maybeSingle();

    if (!eng || !eng.booked_starts_at || !eng.booked_ends_at) return;
    if (!bookingHoldsTime(eng.status as string)) return;

    const conn = await getValidAccessToken(service, tenantId);
    if (!conn) return; // Google not connected — non-blocking skip

    const [{ data: offering }, { data: person }, { data: tenant }] = await Promise.all([
      service.from("offerings").select("name, video_link, booking_texts").eq("id", eng.offering_id).maybeSingle(),
      service.from("people").select("name, email").eq("id", eng.person_id).maybeSingle(),
      service.from("tenants").select("language_default, skin, labels").eq("id", tenantId).maybeSingle(),
    ]);
    // The studio's own calendar: in the studio's language.
    const language = languageOf(tenant?.language_default as string | null);
    const picked = bookingAnswerIn(eng.booking_answer, language);
    const summary = bookingCalendarTitle(language, {
      offeringName: offering
        ? packageNameIn({ name: (offering.name as string | null) ?? "", booking_texts: offering.booking_texts }, language)
        : null,
      personName: person?.name as string | null,
      status: eng.status as string,
    }, studioWordsOf(tenant));

    // Already in the calendar: keep its title true (e.g. "not paid yet" once it is paid).
    if (eng.google_event_id) {
      await patchEventSummary(conn, eng.google_event_id as string, summary);
      return;
    }

    const eventId = await insertEvent(conn, {
      summary,
      description: [
        person?.email ? `Client: ${person.email}` : "",
        picked ? `${picked.question} ${picked.answer}` : "",
      ].filter(Boolean).join("\n"),
      location: (offering?.video_link as string | null) ?? null,
      start: eng.booked_starts_at as string,
      end: eng.booked_ends_at as string,
      attendeeEmail: (person?.email as string | null) ?? null,
    });

    if (eventId) {
      await service.from("engagements").update({ google_event_id: eventId }).eq("id", engagementId);
    }
  } catch (e) {
    console.error("[sync-booking-event] insert failed", engagementId, String(e));
  }
}

export async function syncBookingEventDelete(
  service: SupabaseClient,
  tenantId: string,
  engagementId: string,
): Promise<void> {
  try {
    const { data: eng } = await service
      .from("engagements")
      .select("id, google_event_id")
      .eq("id", engagementId)
      .maybeSingle();

    if (!eng?.google_event_id) return;

    const conn = await getValidAccessToken(service, tenantId);
    if (!conn) return;

    await deleteEvent(conn, eng.google_event_id as string);
    await service.from("engagements").update({ google_event_id: null }).eq("id", engagementId);
  } catch (e) {
    console.error("[sync-booking-event] delete failed", engagementId, String(e));
  }
}
