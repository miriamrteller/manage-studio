import { studioWordsOf } from "../_shared/email-dist/config/studio-words.js";
import { z } from "npm:zod@4.6.7";
import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { assertCanCreateEngagement } from "../_shared/authorize-engagement-create.ts";
import { resolveEnrolmentNotificationRecipient, resolveTenantAdminNotificationEmails } from "../_shared/enrolment-recipient.ts";
import { syncBookingEventDelete, syncBookingEventInsert } from "../_shared/sync-booking-event.ts";
import { sendLoggedAnnouncement } from "../_shared/logged-announcement.ts";
import { parseEmailTexts } from "../_shared/email-dist/emailTexts.js";
import {
  BOOKING_CHANGEABLE_STATUSES,
  clientCanChangeBooking,
  DEFAULT_LATE_CANCEL_HOURS,
  movedEndsAt,
} from "../_shared/email-dist/bookingChange.js";
import { studioDate } from "../_shared/email-dist/studioTime.js";
import { languageOf } from "../_shared/email-dist/i18n/languages.js";
import { TENANT_SENDER_COLUMNS } from "../_shared/notification-from.ts";
import { resolveEmailLanguage } from "../_shared/resolve-email-language.ts";
import { bookingChangedStudioEmail, bookingMovedClientEmail, bookingWhen } from "../_shared/booking-change.ts";
import { withMonitoring } from "../_shared/monitoring.ts";

/**
 * Move or cancel a booked appointment (owner, 21 Dec 2026: Diary "Move", and clients move or
 * cancel from My bookings).
 *
 *  - The studio (tenant_admin) can move any booking to a time no other booking holds, and may
 *    email the client the new time (in the client's language, with the studio's own words).
 *  - A client can move or cancel their own booking up to the studio's late-cancel time. A move
 *    must be to a free time the Book page offers. The studio gets a short note.
 *  - Payments are never touched. Google Calendar follows (best effort, never undoes the change).
 *
 * "rules" returns the studio's late-cancel time for My bookings.
 *
 * Errors the app shows: taken (time no longer free), too_late (client, inside the late-cancel
 * time), not_changeable (cancelled, past or a shoot).
 */
const BodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("move"),
    engagement_id: z.string().guid(),
    starts_at: z.string().datetime({ offset: true }),
    notify_client: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("cancel"),
    engagement_id: z.string().guid(),
  }),
  // The studio's late-cancel time, so My bookings can say up front what a client can do.
  z.object({ action: z.literal("rules") }),
]);

const HOLDING = BOOKING_CHANGEABLE_STATUSES as readonly string[];

Deno.serve(withMonitoring("change-booking", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const auth = await requireAuthUser(req);
  if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status);

  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await req.json());
  } catch {
    return jsonResponse({ error: "Invalid request body" }, 400);
  }

  const service = createServiceClient();
  const { data: profile } = await service
    .from("user_profiles")
    .select("tenant_id, role, email")
    .eq("id", auth.user.id)
    .single();
  const tenantId = profile?.tenant_id as string | undefined;
  if (!tenantId) return jsonResponse({ error: "Unauthorized" }, 401);
  const roles = (profile?.role as string[] | null) ?? [];
  const isAdmin = roles.includes("tenant_admin") || roles.includes("super_admin");

  if (body.action === "rules") {
    return jsonResponse({ late_cancel_hours: await lateCancelHoursOf(service, tenantId) });
  }

  const { data: engagement } = await service
    .from("engagements")
    .select("id, tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at")
    .eq("id", body.engagement_id)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (!engagement?.booked_starts_at || !engagement.booked_ends_at) {
    return jsonResponse({ error: "Booking not found" }, 404);
  }

  const allowed = await assertCanCreateEngagement(service, {
    authUserId: auth.user.id,
    tenantId,
    personId: engagement.person_id as string,
  });
  if (!allowed.ok) return jsonResponse({ error: allowed.error }, allowed.status);

  // Clients change appointments only; a shoot is agreed with the studio.
  if (!isAdmin) {
    const { data: job } = await service
      .from("job_details")
      .select("engagement_id")
      .eq("engagement_id", engagement.id)
      .maybeSingle();
    if (job) return jsonResponse({ error: "not_changeable" }, 409);
  }
  // The studio cancels from the Diary's own Cancel, where it decides on any charge.
  if (isAdmin && body.action === "cancel") return jsonResponse({ error: "Use the Diary to cancel" }, 400);

  const oldStart = engagement.booked_starts_at as string;
  const oldEnd = engagement.booked_ends_at as string;
  if (!HOLDING.includes(engagement.status as string)) return jsonResponse({ error: "not_changeable" }, 409);

  if (!isAdmin) {
    const check = clientCanChangeBooking({
      status: engagement.status as string,
      startsAt: oldStart,
      lateCancelHours: await lateCancelHoursOf(service, tenantId),
    });
    if (check !== "ok") return jsonResponse({ error: check }, 409);
  }

  const { data: tenant } = await service
    .from("tenants")
    .select(`id, name, subdomain, language_default, primary_color, accent_color, email_texts, skin, labels, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", tenantId)
    .single();
  if (!tenant) return jsonResponse({ error: "Studio not found" }, 404);

  const [{ data: offering }, { data: person }] = await Promise.all([
    service.from("offerings").select("name, location").eq("id", engagement.offering_id).maybeSingle(),
    service.from("people").select("name").eq("id", engagement.person_id).eq("tenant_id", tenantId).maybeSingle(),
  ]);
  const serviceName = (offering?.name as string | null) ?? null;
  const clientName = (person?.name as string | null) ?? null;
  const studioLang = languageOf(tenant.language_default, "he");
  const now = new Date().toISOString();

  if (body.action === "cancel") {
    const { error } = await service
      .from("engagements")
      .update({ status: "cancelled", cancelled_at: now, cancellation_reason: "client_cancelled", updated_at: now })
      .eq("id", engagement.id)
      .eq("tenant_id", tenantId)
      .in("status", HOLDING);
    if (error) return jsonResponse({ error: "Could not cancel the booking" }, 500);
    await syncBookingEventDelete(service, tenantId, engagement.id as string);
    await service.from("audit_log").insert({
      tenant_id: tenantId,
      actor_id: auth.user.id,
      action: "client.booking_cancelled",
      entity_type: "engagement",
      entity_id: engagement.id,
      before_state: { status: engagement.status, booked_starts_at: oldStart },
      after_state: { status: "cancelled", cancellation_reason: "client_cancelled" },
    });
    await notifyStudio(service, tenant, tenantId, {
      key: `booking_cancelled:${engagement.id}`,
      email: bookingChangedStudioEmail({
        lang: studioLang,
        studioWords: studioWordsOf(tenant),
        action: "cancelled",
        clientName,
        service: serviceName,
        oldWhen: bookingWhen(oldStart, oldEnd, studioLang),
      }),
    });
    return jsonResponse({ ok: true });
  }

  // Move.
  const newStart = new Date(body.starts_at).toISOString();
  const newEnd = movedEndsAt(oldStart, oldEnd, newStart);
  if (!newEnd) return jsonResponse({ error: "Invalid time" }, 400);
  if (new Date(newStart).getTime() <= Date.now()) return jsonResponse({ error: "taken" }, 409);
  if (newStart === oldStart) return jsonResponse({ ok: true, unchanged: true });

  if (!isAdmin) {
    // A client can only pick a time the Book page offers.
    const { data: slots, error: slotError } = await service.rpc("get_available_slots", {
      p_subdomain: tenant.subdomain,
      p_offering_id: engagement.offering_id,
      p_date: studioDate(new Date(newStart)),
    });
    if (slotError) return jsonResponse({ error: "Could not check the time" }, 500);
    const free = ((slots ?? []) as Array<{ starts_at: string }>).some(
      (s) => new Date(s.starts_at).getTime() === new Date(newStart).getTime(),
    );
    if (!free) return jsonResponse({ error: "taken" }, 409);
  }

  // No other booking or hold may share the time.
  const [{ data: clash }, { data: hold }] = await Promise.all([
    service
      .from("engagements")
      .select("id")
      .eq("tenant_id", tenantId)
      .neq("id", engagement.id)
      .in("status", HOLDING)
      .lt("booked_starts_at", newEnd)
      .gt("booked_ends_at", newStart)
      .limit(1),
    service
      .from("scheduling_holds")
      .select("id")
      .eq("tenant_id", tenantId)
      .is("released_at", null)
      .gt("expires_at", now)
      .lt("starts_at", newEnd)
      .gt("ends_at", newStart)
      .limit(1),
  ]);
  if ((clash ?? []).length > 0 || (hold ?? []).length > 0) return jsonResponse({ error: "taken" }, 409);

  const { error: moveError } = await service
    .from("engagements")
    .update({ booked_starts_at: newStart, booked_ends_at: newEnd, updated_at: now })
    .eq("id", engagement.id)
    .eq("tenant_id", tenantId)
    .eq("booked_starts_at", oldStart);
  if (moveError) return jsonResponse({ error: "Could not move the booking" }, 500);

  // Google: the old event goes, the new one is added (best effort inside the helpers).
  await syncBookingEventDelete(service, tenantId, engagement.id as string);
  await syncBookingEventInsert(service, tenantId, engagement.id as string);

  await service.from("audit_log").insert({
    tenant_id: tenantId,
    actor_id: auth.user.id,
    actor_email: isAdmin ? ((profile?.email as string | null) ?? null) : null,
    action: isAdmin ? "admin.booking_moved" : "client.booking_moved",
    entity_type: "engagement",
    entity_id: engagement.id,
    before_state: { booked_starts_at: oldStart, booked_ends_at: oldEnd },
    after_state: { booked_starts_at: newStart, booked_ends_at: newEnd },
  });

  let emailed = false;
  if (isAdmin && body.action === "move" && body.notify_client) {
    try {
      const recipient = await resolveEnrolmentNotificationRecipient(service, tenantId, engagement.person_id as string);
      if (recipient?.email) {
        const lang = await resolveEmailLanguage(service, {
          tenantId,
          personId: recipient.personId,
          tenantDefault: tenant.language_default as string | null,
        });
        const email = bookingMovedClientEmail({
          lang,
          studioWords: studioWordsOf(tenant),
          clientName: recipient.name,
          service: serviceName,
          studio: tenant.name as string,
          oldWhen: bookingWhen(oldStart, oldEnd, lang),
          newWhen: bookingWhen(newStart, newEnd, lang),
          location: (offering?.location as string | null) ?? null,
          words: parseEmailTexts((tenant as { email_texts?: unknown }).email_texts, "booking_moved"),
        });
        emailed = await sendLoggedAnnouncement(service, {
          tenant: tenant as Record<string, unknown>,
          tenantId,
          to: recipient.email,
          personId: recipient.personId,
          key: `booking_moved:${engagement.id}:${newStart}`,
          templateName: "booking_moved",
          subject: email.subject,
          body: email.body,
          language: lang,
          variables: { engagement_id: engagement.id },
        });
      }
    } catch (err) {
      console.error("[change-booking] client email failed", engagement.id, err);
    }
  }

  if (!isAdmin) {
    await notifyStudio(service, tenant, tenantId, {
      key: `booking_moved_by_client:${engagement.id}:${newStart}`,
      email: bookingChangedStudioEmail({
        lang: studioLang,
        studioWords: studioWordsOf(tenant),
        action: "moved",
        clientName,
        service: serviceName,
        oldWhen: bookingWhen(oldStart, oldEnd, studioLang),
        newWhen: bookingWhen(newStart, newEnd, studioLang),
      }),
    });
  }

  return jsonResponse({ ok: true, starts_at: newStart, ends_at: newEnd, emailed });
}));

/** The studio's note about a client's change. Best effort: never undoes the change. */
async function notifyStudio(
  service: ReturnType<typeof createServiceClient>,
  tenant: Record<string, unknown>,
  tenantId: string,
  input: { key: string; email: { subject: string; body: string } },
): Promise<void> {
  try {
    const admins = await resolveTenantAdminNotificationEmails(service, tenantId);
    for (const to of admins) {
      await sendLoggedAnnouncement(service, {
        tenant,
        tenantId,
        to,
        personId: null,
        key: `${input.key}:${to}`,
        templateName: "booking_changed_by_client",
        subject: input.email.subject,
        body: input.email.body,
      });
    }
  } catch (err) {
    console.error("[change-booking] studio note failed", err);
  }
}

/** The studio's late-cancel time in hours (default 24). */
async function lateCancelHoursOf(service: ReturnType<typeof createServiceClient>, tenantId: string): Promise<number> {
  const { data } = await service
    .from("tenant_scheduling_settings")
    .select("late_cancel_hours")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  const hours = data?.late_cancel_hours as number | null | undefined;
  return typeof hours === "number" && hours >= 0 ? hours : DEFAULT_LATE_CANCEL_HOURS;
}
