import { corsHeaders, jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { resolveEnrolmentNotificationRecipient } from "../_shared/enrolment-recipient.ts";
import { sendEnrolmentPayLink } from "../_shared/enrolment-link-send.ts";
import { verifyWaiverToken } from "../_shared/waiver-token.ts";
import { LINK_RESEND_COOLDOWN_MINUTES } from "../_shared/email-dist/linkStopped.js";
import { withMonitoring } from "../_shared/monitoring.ts";

/**
 * The studio sends a place's payment link ("Send link", "Send reminder", "Book and send pay link").
 *
 *   { action: "resend", token }   (no sign-in: the old link, even expired, is the credential)
 *     → a client whose class payment link has stopped working presses "Email me a new link".
 *       A fresh link goes to the email on the studio's record, never to whoever pressed, so a
 *       forwarded email can't be used to get in. Only while the place still waits for payment,
 *       and at most once per place every few minutes. Always answers { ok: true }, so the page
 *       never tells a stranger whether the place exists (bug 24 Dec 2026: stopped links were a
 *       dead end).
 */
interface SendAdminEnrolmentLinkBody {
  engagementId: string;
  /** Omitted: the client's own email (the guardian's for a child). */
  recipientEmail?: string;
  recipientName?: string;
  overrideReason?: string;
  skipNotificationEmail?: boolean;
}

const APP_URL = Deno.env.get("APP_URL") ?? "";

function getAppBaseUrl(req: Request): string {
  if (APP_URL) return APP_URL;
  const origin = req.headers.get("origin")?.trim();
  if (!origin) return "";
  try {
    return new URL(origin).origin;
  } catch {
    return "";
  }
}

Deno.serve(withMonitoring("send-admin-enrolment-link", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    const raw = await req.clone().json().catch(() => null) as { action?: unknown; token?: unknown } | null;
    if (raw?.action === "resend") {
      const token = typeof raw.token === "string" ? raw.token : "";
      if (!token || token.length > 2000) return jsonResponse({ ok: false }, 400);
      // Only the configured app address: never one taken from the caller's request.
      await resendStoppedLink(createServiceClient(), token, APP_URL);
      return jsonResponse({ ok: true });
    }

    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.replace("Bearer ", "");
    if (!token) return jsonResponse({ error: "Missing authorization" }, 401);

    const service = createServiceClient();
    const { data: { user }, error: authError } = await service.auth.getUser(token);
    if (authError || !user) return jsonResponse({ error: "Unauthorized" }, 401);

    const { data: profile } = await service
      .from("user_profiles")
      .select("id, tenant_id, role, email")
      .eq("id", user.id)
      .single();
    if (!profile?.tenant_id) return jsonResponse({ error: "User has no tenant" }, 403);
    const roles = (profile.role as string[] | null) ?? [];
    if (!roles.includes("tenant_admin") && !roles.includes("super_admin")) {
      return jsonResponse({ error: "Forbidden" }, 403);
    }

    const body = (await req.json()) as SendAdminEnrolmentLinkBody;
    if (!body.engagementId) {
      return jsonResponse({ error: "engagementId is required" }, 400);
    }

    const tenantId = profile.tenant_id as string;

    const nowIso = new Date().toISOString();
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const oneMinuteAgo = new Date(Date.now() - 60 * 1000).toISOString();

    const { count: tenantHourlyCount } = await service
      .from("audit_log")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("action", "admin.enrolment_link_sent")
      .gte("created_at", oneHourAgo);
    if ((tenantHourlyCount ?? 0) >= 20) {
      return jsonResponse({ error: "Too many enrolment links sent recently. Please try again shortly." }, 429);
    }

    const { data: recentSameEngagement } = await service
      .from("audit_log")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("action", "admin.enrolment_link_sent")
      .eq("entity_type", "engagement")
      .eq("entity_id", body.engagementId)
      .gte("created_at", oneMinuteAgo)
      .limit(1)
      .maybeSingle();
    if (recentSameEngagement?.id) {
      return jsonResponse({ error: "Please wait before sending another link for this enrolment." }, 429);
    }

    const { data: engagement } = await service
      .from("engagements")
      .select("id, tenant_id, person_id, status, offering_id")
      .eq("id", body.engagementId)
      .eq("tenant_id", tenantId)
      .single();
    if (!engagement) return jsonResponse({ error: "Engagement not found" }, 404);
    if (engagement.status !== "pending_payment") {
      return jsonResponse({ error: "Engagement is not pending payment" }, 409);
    }

    const { data: student } = await service
      .from("people")
      .select("name, account_id, email")
      .eq("id", engagement.person_id)
      .eq("tenant_id", tenantId)
      .single();
    if (!student) return jsonResponse({ error: "Student not found" }, 404);

    const resolvedRecipient = await resolveEnrolmentNotificationRecipient(
      service,
      tenantId,
      engagement.person_id as string,
    );
    const guardianEmail = resolvedRecipient?.email ?? null;
    // No address given (e.g. "Send reminder" on Finance > Owed to you): the client's own one.
    const recipientEmail = (body.recipientEmail ?? guardianEmail ?? "").trim().toLowerCase();
    if (!recipientEmail) return jsonResponse({ error: "recipientEmail is required" }, 400);
    const guardianName =
      body.recipientName ?? resolvedRecipient?.name ?? (student.name as string);

    const isOverride = guardianEmail ? recipientEmail !== guardianEmail : false;
    if (isOverride && !body.overrideReason?.trim()) {
      return jsonResponse({ error: "overrideReason is required when recipient differs from guardian email" }, 400);
    }

    const appBaseUrl = getAppBaseUrl(req);
    if (!appBaseUrl) {
      return jsonResponse({ error: "APP_URL is not configured and request origin is unavailable" }, 500);
    }
    const { paymentUrl, emailSent, emailError } = await sendEnrolmentPayLink(service, {
      tenantId,
      engagement: {
        id: engagement.id as string,
        person_id: engagement.person_id as string,
        offering_id: engagement.offering_id as string,
      },
      recipientEmail,
      recipientName: guardianName,
      studentName: student.name as string,
      appBaseUrl,
      skipEmail: body.skipNotificationEmail,
    });

    await service.from("audit_log").insert({
      tenant_id: tenantId,
      actor_id: profile.id,
      actor_email: profile.email as string | null,
      action: "admin.enrolment_link_sent",
      entity_type: "engagement",
      entity_id: engagement.id,
      after_state: {
        resolved_guardian_email: guardianEmail,
        recipient_email: recipientEmail,
        override_reason: body.overrideReason ?? null,
        outcome: emailSent ? "sent" : "email_failed",
        email_error: emailError,
        sent_at: nowIso,
      },
    });

    return jsonResponse({
      success: true,
      paymentUrl,
      emailSent,
      recipientEmail: emailSent ? recipientEmail : null,
      ...(emailError ? { warning: emailError } : {}),
    });
  } catch (err) {
    console.error("[send-admin-enrolment-link]", err);
    return internalError("send-admin-enrolment-link", err);
  }
}));


/** "Email me a new link" from a class payment link that has stopped working (see the top). */
async function resendStoppedLink(
  service: ReturnType<typeof createServiceClient>,
  token: string,
  appBaseUrl: string,
): Promise<void> {
  if (!appBaseUrl) return;
  // Still signed by the studio: an expired link may ask; a made-up one may not.
  const payload = await verifyWaiverToken(service, token, { allowExpired: true });
  if (!payload?.eid || payload.lid) return;
  const tenantId = payload.tid;

  const { data: engagement } = await service
    .from("engagements")
    .select("id, tenant_id, person_id, status, offering_id")
    .eq("id", payload.eid)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (!engagement || engagement.status !== "pending_payment") return;

  const since = new Date(Date.now() - LINK_RESEND_COOLDOWN_MINUTES * 60 * 1000).toISOString();
  const { data: recent } = await service
    .from("audit_log")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("action", "client.enrolment_link_resent")
    .eq("entity_type", "engagement")
    .eq("entity_id", engagement.id)
    .gte("created_at", since)
    .limit(1)
    .maybeSingle();
  if (recent?.id) return;

  const recipient = await resolveEnrolmentNotificationRecipient(service, tenantId, engagement.person_id as string);
  const recipientEmail = recipient?.email?.trim().toLowerCase() ?? "";
  if (!recipientEmail) return;
  const { data: student } = await service
    .from("people")
    .select("name")
    .eq("id", engagement.person_id)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  const studentName = (student?.name as string | undefined) ?? recipient?.name ?? "";

  const { emailSent, emailError } = await sendEnrolmentPayLink(service, {
    tenantId,
    engagement: {
      id: engagement.id as string,
      person_id: engagement.person_id as string,
      offering_id: engagement.offering_id as string,
    },
    recipientEmail,
    recipientName: recipient?.name ?? studentName,
    studentName,
    appBaseUrl,
  });

  await service.from("audit_log").insert({
    tenant_id: tenantId,
    actor_id: null,
    actor_email: null,
    action: "client.enrolment_link_resent",
    entity_type: "engagement",
    entity_id: engagement.id,
    after_state: { outcome: emailSent ? "sent" : "email_failed", email_error: emailError },
  });
}
