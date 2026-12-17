import { z } from "npm:zod@4.6.7";
import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { classMoveEmail, keptMonthlyAmount, MOVABLE_STATUSES, type MoveClass } from "../_shared/class-move.ts";
import { resolveEnrolmentNotificationRecipient } from "../_shared/enrolment-recipient.ts";
import { sendLoggedAnnouncement } from "../_shared/logged-announcement.ts";
import { parseEmailTexts } from "../_shared/email-dist/emailTexts.js";
import { withMonitoring } from "../_shared/monitoring.ts";
import { TENANT_SENDER_COLUMNS } from "../_shared/notification-from.ts";

/**
 * People › Students › tick students › "Move to another class" (owner, 15 Dec 2026).
 * Moves enrolments from one class to another: the enrolment keeps its payments,
 * payment plan, discounts and price (see _shared/class-move.ts). Without
 * person_ids, everyone in the class moves ("Move the whole class").
 * Students already in the new class are skipped. With notify, each family gets
 * an automatic email (English then Hebrew) with the new day and time.
 */
const BodySchema = z.object({
  from_offering_id: z.string().guid(),
  to_offering_id: z.string().guid(),
  person_ids: z.array(z.string().guid()).min(1).max(500).optional(),
  notify: z.boolean(),
});

type Skip = { person_id: string; reason: "already_in_class" | "failed" };

const OFFERING_COLUMNS = "id, name, day_of_week, start_time, location, season_id, price_minor";

Deno.serve(withMonitoring("move-students", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const auth = await requireAuthUser(req);
  if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status);

  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await req.json());
  } catch {
    return jsonResponse({ error: "Invalid body" }, 400);
  }
  if (body.from_offering_id === body.to_offering_id) {
    return jsonResponse({ error: "Pick a different class", code: "same_class" }, 400);
  }

  const service = createServiceClient();
  const { data: profile } = await service
    .from("user_profiles")
    .select("tenant_id, role, email")
    .eq("id", auth.user.id)
    .single();
  if (!profile?.tenant_id || !Array.isArray(profile.role) || !profile.role.includes("tenant_admin")) {
    return jsonResponse({ error: "tenant_admin role required" }, 403);
  }
  const tenantId = profile.tenant_id as string;

  const { data: offeringRows, error: offeringError } = await service
    .from("offerings")
    .select(OFFERING_COLUMNS)
    .eq("tenant_id", tenantId)
    .in("id", [body.from_offering_id, body.to_offering_id]);
  if (offeringError) return jsonResponse({ error: "Could not load the classes" }, 500);
  type OfferingRow = MoveClass & { id: string; season_id: string | null; price_minor: number | null };
  const offerings = new Map(((offeringRows ?? []) as OfferingRow[]).map((o) => [o.id, o]));
  const from = offerings.get(body.from_offering_id);
  const to = offerings.get(body.to_offering_id);
  if (!from || !to) return jsonResponse({ error: "Class not found", code: "not_found" }, 404);

  let engagementQuery = service
    .from("engagements")
    .select("id, person_id, discount_minor")
    .eq("tenant_id", tenantId)
    .eq("offering_id", from.id)
    .in("status", [...MOVABLE_STATUSES]);
  if (body.person_ids) engagementQuery = engagementQuery.in("person_id", body.person_ids);
  const { data: engagementRows, error: engagementError } = await engagementQuery;
  if (engagementError) return jsonResponse({ error: "Could not load the enrolments" }, 500);
  const engagements = (engagementRows ?? []) as Array<{ id: string; person_id: string; discount_minor: number | null }>;
  if (engagements.length === 0) return jsonResponse({ ok: true, moved: 0, skipped: [], emailed: 0, emailFailed: 0 });

  // Already in the new class: leave them where they are.
  const personIds = [...new Set(engagements.map((e) => e.person_id))];
  const { data: existingRows } = await service
    .from("engagements")
    .select("person_id")
    .eq("tenant_id", tenantId)
    .eq("offering_id", to.id)
    .in("status", [...MOVABLE_STATUSES])
    .in("person_id", personIds);
  const alreadyIn = new Set(((existingRows ?? []) as Array<{ person_id: string }>).map((r) => r.person_id));

  const { data: scheduleRows } = await service
    .from("billing_schedules")
    .select("id, engagement_id, amount_minor, amount_note")
    .eq("tenant_id", tenantId)
    .in("engagement_id", engagements.map((e) => e.id));
  const schedules = new Map(
    ((scheduleRows ?? []) as Array<{ id: string; engagement_id: string; amount_minor: number | null; amount_note: string | null }>)
      .map((s) => [s.engagement_id, s]),
  );

  const skipped: Skip[] = [];
  const moved: Array<{ id: string; person_id: string }> = [];
  const now = new Date().toISOString();
  for (const engagement of engagements) {
    if (alreadyIn.has(engagement.person_id)) {
      skipped.push({ person_id: engagement.person_id, reason: "already_in_class" });
      continue;
    }
    const { error: moveError } = await service
      .from("engagements")
      .update({ offering_id: to.id, season_id: to.season_id, updated_at: now })
      .eq("id", engagement.id)
      .eq("tenant_id", tenantId)
      .eq("offering_id", from.id);
    if (moveError) {
      console.error("[move-students] move failed", engagement.id, moveError.message);
      skipped.push({ person_id: engagement.person_id, reason: "failed" });
      continue;
    }

    // A monthly plan keeps the price it had.
    const schedule = schedules.get(engagement.id);
    let keptAmount: number | null = null;
    if (schedule) {
      keptAmount = keptMonthlyAmount({
        oldClassPriceMinor: from.price_minor,
        newClassPriceMinor: to.price_minor,
        studentAmountMinor: schedule.amount_minor,
        discountMinor: engagement.discount_minor,
      });
      if (keptAmount != null) {
        const { error: keepError } = await service
          .from("billing_schedules")
          .update({ amount_minor: keptAmount, amount_note: `Kept the price of ${from.name} after moving class`, updated_at: now })
          .eq("id", schedule.id);
        if (keepError) console.error("[move-students] keep price failed", schedule.id, keepError.message);
      }
    }

    moved.push(engagement);
    await service.from("audit_log").insert({
      tenant_id: tenantId,
      actor_id: auth.user.id,
      actor_email: (profile.email as string | null) ?? null,
      action: "admin.student_moved_class",
      entity_type: "engagement",
      entity_id: engagement.id,
      before_state: { offering_id: from.id },
      after_state: { offering_id: to.id, season_id: to.season_id, kept_amount_minor: keptAmount },
    });
  }

  let emailed = 0;
  let emailFailed = 0;
  if (body.notify && moved.length > 0) {
    const { data: tenant } = await service
      .from("tenants")
      .select(`id, name, language_default, primary_color, accent_color, email_texts, ${TENANT_SENDER_COLUMNS}`)
      .eq("id", tenantId)
      .single();
    const { data: studentRows } = await service
      .from("people")
      .select("id, name")
      .eq("tenant_id", tenantId)
      .in("id", moved.map((m) => m.person_id));
    const names = new Map(((studentRows ?? []) as Array<{ id: string; name: string | null }>).map((p) => [p.id, p.name]));

    for (const engagement of moved) {
      if (!tenant) break;
      const recipient = await resolveEnrolmentNotificationRecipient(service, tenantId, engagement.person_id);
      if (!recipient?.email) continue;
      const { data: pref } = await service
        .from("contact_preferences")
        .select("email_opted_in")
        .eq("tenant_id", tenantId)
        .eq("person_id", recipient.personId)
        .is("account_member_id", null)
        .maybeSingle();
      if (pref?.email_opted_in === false) continue;
      const studentName = names.get(engagement.person_id) ?? null;
      const email = classMoveEmail({
        parentName: recipient.personId === engagement.person_id ? studentName : recipient.name,
        studentName: recipient.personId === engagement.person_id ? null : studentName,
        from,
        to,
        studio: tenant.name as string,
        // The studio's own words (owner, 17 Dec 2026).
        words: parseEmailTexts((tenant as { email_texts?: unknown }).email_texts, "class_move"),
      });
      try {
        const sent = await sendLoggedAnnouncement(service, {
          tenant: tenant as Record<string, unknown>,
          tenantId,
          to: recipient.email,
          personId: recipient.personId,
          key: `class_move:${engagement.id}:${to.id}:${now}`,
          templateName: "class_move",
          subject: email.subject,
          body: email.body,
          language: "en",
          variables: { engagement_id: engagement.id, from_offering_id: from.id, to_offering_id: to.id },
        });
        if (sent) emailed += 1;
        else emailFailed += 1;
      } catch (err) {
        console.error("[move-students] email failed", engagement.id, err);
        emailFailed += 1;
      }
    }
  }

  return jsonResponse({ ok: true, moved: moved.length, skipped, emailed, emailFailed });
}));
