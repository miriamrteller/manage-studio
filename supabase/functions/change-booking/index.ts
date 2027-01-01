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
import { type Language, languageOf } from "../_shared/email-dist/i18n/languages.js";
import { packageNameIn } from "../_shared/email-dist/bookingTexts.js";
import { formatCurrency } from "../_shared/email-dist/format.js";
import { currencyOf } from "../_shared/email-dist/currency.js";
import { extractWaiverToken, verifyWaiverToken } from "../_shared/waiver-token.ts";
import { resolveAllowedTokenRecipientEmails } from "../_shared/token-recipient.ts";
import { refundBooking } from "../_shared/payments/refund-booking.ts";
import { TENANT_SENDER_COLUMNS } from "../_shared/notification-from.ts";
import { resolveEmailLanguage } from "../_shared/resolve-email-language.ts";
import { bookAgainFreeEmail, bookingChangedStudioEmail, bookingMovedClientEmail, bookingWhen } from "../_shared/booking-change.ts";
import { tenantBaseUrl } from "../_shared/tenant-url.ts";
import { bookingLinkPath, newBookingCode } from "../_shared/email-dist/bookingLink.js";
import { FREE_COUPON_PERCENT } from "../_shared/email-dist/freeCoupon.js";
import { withMonitoring } from "../_shared/monitoring.ts";
import { availableSlots, eachIsoDate } from "../_shared/available-slots.ts";

/**
 * Move or cancel a booked appointment (owner, 21 Dec 2026: Diary "Move", and clients move or
 * cancel from My bookings).
 *
 *  - The studio (tenant_admin) can move any booking to a time no other booking holds, and may
 *    email the client the new time (in the client's language, with the studio's own words).
 *  - A client can move or cancel their own booking up to the studio's late-cancel time. A move
 *    must be to a free time the Book page offers. The studio gets a short note.
 *  - A move never touches payments. A client's cancel in time gives everything they paid back by
 *    itself when the studio ticked "Give the money back when they cancel in time" (owner, 29 Dec
 *    2026); otherwise payments are not touched. Google Calendar follows (best effort).
 *  - A client is signed in, or opens the booking's own secure link (WaiverToken), which works for
 *    that one booking only.
 *
 * "rules" returns the studio's late-cancel time for My bookings. "times" returns the free times a
 * booking can move to: the Book page's times, worked out as if this booking weren't there, so it
 * can move to the time right next to itself when the studio keeps the times next to a booking
 * free (1 Jan 2027).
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
  // Studio only: a code for one free booking of the same package, emailed to the client ("Let
  // them book again free", owner, 29 Dec 2026).
  z.object({
    action: z.literal("invite_again"),
    engagement_id: z.string().guid(),
  }),
  // The studio's late-cancel time, so My bookings can say up front what a client can do.
  z.object({ action: z.literal("rules") }),
  // The free times this booking can move to (YYYY-MM-DD, Israel dates, inclusive).
  z.object({
    action: z.literal("times"),
    engagement_id: z.string().guid(),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
]);

const HOLDING = BOOKING_CHANGEABLE_STATUSES as readonly string[];

Deno.serve(withMonitoring("change-booking", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await req.json());
  } catch {
    return jsonResponse({ error: "Invalid request body" }, 400);
  }

  const service = createServiceClient();
  const who = await whoIsChanging(service, req, body.action === "rules" ? null : body.engagement_id);
  if ("error" in who) return jsonResponse({ error: who.error }, who.status);
  const { tenantId, isAdmin, userId } = who;

  if (body.action === "rules") {
    return jsonResponse({
      late_cancel_hours: await lateCancelHoursOf(service, tenantId),
      refund_on_client_cancel: await refundsOnClientCancel(service, tenantId),
    });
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

  if (userId) {
    const allowed = await assertCanCreateEngagement(service, {
      authUserId: userId,
      tenantId,
      personId: engagement.person_id as string,
    });
    if (!allowed.ok) return jsonResponse({ error: allowed.error }, allowed.status);
  } else {
    const emails = await resolveAllowedTokenRecipientEmails(service, {
      tenantId,
      engagementId: engagement.id as string,
      personId: engagement.person_id as string,
    });
    if (!who.email || !emails.has(who.email)) return jsonResponse({ error: "Unauthorized" }, 403);
  }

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

  if (body.action === "invite_again") {
    if (!isAdmin) return jsonResponse({ error: "tenant_admin role required" }, 403);
    const emailed = await inviteAgainFree(service, {
      tenantId,
      engagementId: engagement.id as string,
      personId: engagement.person_id as string,
      offeringId: engagement.offering_id as string,
      actorId: userId,
    });
    return emailed === null
      ? jsonResponse({ error: "Could not make the code" }, 500)
      : jsonResponse({ ok: true, emailed });
  }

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
    .select(`id, name, subdomain, currency, language_default, primary_color, accent_color, email_texts, skin, labels, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", tenantId)
    .single();
  if (!tenant) return jsonResponse({ error: "Studio not found" }, 404);

  if (body.action === "times") {
    const dates = eachIsoDate(body.start_date, body.end_date);
    if (!dates) return jsonResponse({ error: "Invalid dates" }, 400);
    try {
      return jsonResponse(
        await availableSlots(service, {
          subdomain: tenant.subdomain as string,
          offeringId: engagement.offering_id as string,
          dates,
          movingEngagementId: engagement.id as string,
        }),
      );
    } catch (e) {
      console.error("[change-booking] times", e);
      return jsonResponse({ error: "Could not check the times" }, 500);
    }
  }

  const [{ data: offering }, { data: person }] = await Promise.all([
    service.from("offerings").select("name, location, booking_texts").eq("id", engagement.offering_id).maybeSingle(),
    service.from("people").select("name").eq("id", engagement.person_id).eq("tenant_id", tenantId).maybeSingle(),
  ]);
  const clientName = (person?.name as string | null) ?? null;
  const studioLang = languageOf(tenant.language_default, "he");
  const serviceIn = (lang: Language) =>
    offering ? packageNameIn({ name: (offering.name as string | null) ?? "", booking_texts: offering.booking_texts }, lang) : null;
  const serviceName = serviceIn(studioLang);
  const now = new Date().toISOString();

  if (body.action === "cancel") {
    const refunds = await refundsOnClientCancel(service, tenantId);
    const { data: cancelled, error } = await service
      .from("engagements")
      .update({ status: "cancelled", cancelled_at: now, cancellation_reason: "client_cancelled", updated_at: now })
      .eq("id", engagement.id)
      .eq("tenant_id", tenantId)
      .in("status", HOLDING)
      .select("id");
    if (error) return jsonResponse({ error: "Could not cancel the booking" }, 500);
    // Pressed twice, or the studio cancelled it a moment ago: cancelled once, refunded once.
    if ((cancelled ?? []).length === 0) return jsonResponse({ error: "not_changeable" }, 409);
    const refund = refunds
      ? await refundBooking(service, { tenantId, engagementId: engagement.id as string, reason: "Client cancelled in time" })
      : null;
    const refundMinor = refund ? refund.refundedMinor + refund.leftForStudioMinor : 0;
    await syncBookingEventDelete(service, tenantId, engagement.id as string);
    await service.from("audit_log").insert({
      tenant_id: tenantId,
      actor_id: userId,
      action: "client.booking_cancelled",
      entity_type: "engagement",
      entity_id: engagement.id,
      before_state: { status: engagement.status, booked_starts_at: oldStart },
      after_state: {
        status: "cancelled",
        cancellation_reason: "client_cancelled",
        ...(refund ? { refunded_minor: refund.refundedMinor, left_for_studio_minor: refund.leftForStudioMinor } : {}),
      },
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
        ...(refund && refundMinor > 0
          ? {
            refund: {
              amount: formatCurrency(refundMinor, currencyOf(refund.currency, tenant.currency as string | null), studioLang),
              returned: refund.leftForStudioMinor === 0,
            },
          }
          : {}),
      }),
    });
    return jsonResponse({
      ok: true,
      ...(refund && refundMinor > 0
        ? {
          refund: {
            amount_minor: refundMinor,
            currency: currencyOf(refund.currency, tenant.currency as string | null),
            returned: refund.leftForStudioMinor === 0,
          },
        }
        : {}),
    });
  }

  // Move.
  const newStart = new Date(body.starts_at).toISOString();
  const newEnd = movedEndsAt(oldStart, oldEnd, newStart);
  if (!newEnd) return jsonResponse({ error: "Invalid time" }, 400);
  if (new Date(newStart).getTime() <= Date.now()) return jsonResponse({ error: "taken" }, 409);
  if (newStart === oldStart) return jsonResponse({ ok: true, unchanged: true });

  if (!isAdmin) {
    // A client can only pick a time the Book page offers, leaving this booking itself out (so it
    // can move next to where it is now when the studio keeps the times next to a booking free).
    const { data: slots, error: slotError } = await service.rpc("get_available_slots_moving", {
      p_subdomain: tenant.subdomain,
      p_offering_id: engagement.offering_id,
      p_date: studioDate(new Date(newStart)),
      p_moving: engagement.id,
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
    actor_id: userId,
    actor_email: isAdmin ? who.email : null,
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
          service: serviceIn(lang),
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

type Who =
  | { tenantId: string; isAdmin: boolean; userId: string | null; email: string | null }
  | { error: string; status: number };

/** The signed-in studio or client, or the client who opened this booking's own secure link. */
async function whoIsChanging(
  service: ReturnType<typeof createServiceClient>,
  req: Request,
  engagementId: string | null,
): Promise<Who> {
  const rawToken = extractWaiverToken(req.headers.get("Authorization"));
  if (rawToken) {
    const token = await verifyWaiverToken(service, rawToken);
    if (!token || !engagementId || token.eid !== engagementId) return { error: "Unauthorized", status: 401 };
    return { tenantId: token.tid, isAdmin: false, userId: null, email: token.em.trim().toLowerCase() };
  }
  const auth = await requireAuthUser(req);
  if ("error" in auth) return { error: auth.error ?? "Unauthorized", status: auth.status ?? 401 };
  const { data: profile } = await service
    .from("user_profiles")
    .select("tenant_id, role, email")
    .eq("id", auth.user.id)
    .single();
  if (!profile?.tenant_id) return { error: "Unauthorized", status: 401 };
  const roles = (profile.role as string[] | null) ?? [];
  return {
    tenantId: profile.tenant_id as string,
    isAdmin: roles.includes("tenant_admin") || roles.includes("super_admin"),
    userId: auth.user.id,
    email: (profile.email as string | null) ?? null,
  };
}

/**
 * Makes an ordinary coupon (free, this client's email, one use, kept to bookings) and emails it with
 * a link that opens the package with everything filled in. Null: nothing was made.
 */
async function inviteAgainFree(
  service: ReturnType<typeof createServiceClient>,
  p: { tenantId: string; engagementId: string; personId: string; offeringId: string; actorId: string | null },
): Promise<boolean | null> {
  const [{ data: tenant }, { data: offering }, recipient] = await Promise.all([
    service
      .from("tenants")
      .select(`id, name, language_default, primary_color, accent_color, ${TENANT_SENDER_COLUMNS}`)
      .eq("id", p.tenantId)
      .single(),
    service.from("offerings").select("id, name, booking_texts").eq("id", p.offeringId).maybeSingle(),
    resolveEnrolmentNotificationRecipient(service, p.tenantId, p.personId),
  ]);
  const email = recipient?.email?.trim().toLowerCase();
  if (!tenant || !offering || !email) return null;
  const row = tenant as unknown as Record<string, unknown> & { subdomain: string; custom_domain?: string | null };

  const code = newBookingCode("FREE", (max) => crypto.getRandomValues(new Uint32Array(1))[0] % max);
  const { error } = await service.from("class_discount_coupons").insert({
    tenant_id: p.tenantId,
    code,
    unit: "percent",
    value: FREE_COUPON_PERCENT,
    applies_to: "first_payment",
    max_uses: 1,
    only_email: email,
    updated_by: p.actorId,
  });
  if (error) {
    console.error("[change-booking] free code", error.message);
    return null;
  }
  await service.from("audit_log").insert({
    tenant_id: p.tenantId,
    actor_id: p.actorId,
    action: "admin.booking_free_again",
    entity_type: "engagement",
    entity_id: p.engagementId,
    after_state: { code },
  });

  const lang = await resolveEmailLanguage(service, {
    tenantId: p.tenantId,
    personId: recipient?.personId ?? p.personId,
    tenantDefault: row.language_default as string | null,
  });
  const text = bookAgainFreeEmail({
    lang,
    clientName: recipient?.name ?? null,
    service: packageNameIn({ name: (offering.name as string | null) ?? "", booking_texts: offering.booking_texts }, lang),
    studio: row.name as string,
    code,
    bookUrl: `${tenantBaseUrl(row)}${bookingLinkPath(offering.id as string, { name: recipient?.name ?? "", email, code })}`,
  });
  return await sendLoggedAnnouncement(service, {
    tenant: row,
    tenantId: p.tenantId,
    to: email,
    personId: recipient?.personId ?? null,
    key: `booking_free_again:${p.engagementId}:${code}`,
    templateName: "booking_free_again",
    subject: text.subject,
    body: text.body,
    language: lang,
    variables: { engagement_id: p.engagementId },
  });
}

/** The studio ticked "Give the money back when they cancel in time". */
async function refundsOnClientCancel(service: ReturnType<typeof createServiceClient>, tenantId: string): Promise<boolean> {
  const { data } = await service
    .from("tenant_scheduling_settings")
    .select("refund_on_client_cancel")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  return data?.refund_on_client_cancel === true;
}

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
