import { classForChild } from "../_shared/collections/build-dunning-email-context.ts";
import { corsHeaders, jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { ownWordsFor } from "../_shared/email-dist/emailTexts.js";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { resolveTenantSender, TENANT_SENDER_COLUMNS, type TenantSenderInput } from "../_shared/notification-from.ts";
import { resolveEnrolmentNotificationRecipient } from "../_shared/enrolment-recipient.ts";
import { signWaiverToken } from "../_shared/waiver-token.ts";
import {
  EMAIL_TEMPLATE_NAMES,
  sendRenderedEmail,
} from "../_shared/email-send.ts";
import { firstSendWaiverWords } from "../_shared/render-waiver-reminder-email.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { resolveEmailLanguage } from "../_shared/resolve-email-language.ts";
import { tenantBaseUrlFor } from "../_shared/tenant-url.ts";

interface SendAdminWaiverLinkBody {
  engagementId: string;
  recipientEmail: string;
  recipientName?: string;
  overrideReason?: string;
}


Deno.serve(withMonitoring("send-admin-waiver-link", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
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

    const body = (await req.json()) as SendAdminWaiverLinkBody;
    if (!body.engagementId || !body.recipientEmail) {
      return jsonResponse({ error: "engagementId and recipientEmail are required" }, 400);
    }
    const recipientEmail = body.recipientEmail.trim().toLowerCase();
    if (!recipientEmail) return jsonResponse({ error: "recipientEmail is required" }, 400);

    const tenantId = profile.tenant_id as string;

    const nowIso = new Date().toISOString();
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const oneMinuteAgo = new Date(Date.now() - 60 * 1000).toISOString();

    const { count: tenantHourlyCount } = await service
      .from("audit_log")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId)
      .eq("action", "admin.waiver_link_sent")
      .gte("created_at", oneHourAgo);
    if ((tenantHourlyCount ?? 0) >= 20) {
      return jsonResponse({ error: "Too many waiver links sent recently. Please try again shortly." }, 429);
    }

    const { data: recentSameEngagement } = await service
      .from("audit_log")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("action", "admin.waiver_link_sent")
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
      .select("id, tenant_id, person_id, status, offering_id, waiver_deadline, form_missing_since")
      .eq("id", body.engagementId)
      .eq("tenant_id", tenantId)
      .single();
    if (!engagement) return jsonResponse({ error: "Engagement not found" }, 404);
    // A paid place kept past its deadline still owes its form: the studio can send a fresh link.
    const formStillOwed = engagement.status === "active" && Boolean(engagement.form_missing_since);
    if (engagement.status !== "pending_waiver" && !formStillOwed) {
      return jsonResponse({ error: "Engagement is not pending waiver" }, 409);
    }

    const { data: tenant } = await service
      .from("tenants")
      .select(`id, name, skin, health_declaration, language_default, primary_color, accent_color, email_texts, ${TENANT_SENDER_COLUMNS}`)
      .eq("id", tenantId)
      .single();
    if (!tenant) return jsonResponse({ error: "Tenant not found" }, 404);

    const { data: student } = await service
      .from("people")
      .select("name")
      .eq("id", engagement.person_id)
      .eq("tenant_id", tenantId)
      .single();
    if (!student) return jsonResponse({ error: "Student not found" }, 404);

    const { data: offering } = await service
      .from("offerings")
      .select("name")
      .eq("id", engagement.offering_id)
      .eq("tenant_id", tenantId)
      .single();

    const resolvedRecipient = await resolveEnrolmentNotificationRecipient(
      service,
      tenantId,
      engagement.person_id as string,
    );
    const guardianEmail = resolvedRecipient?.email ?? null;
    const guardianName =
      body.recipientName ?? resolvedRecipient?.name ?? (student.name as string);

    const isOverride = guardianEmail ? recipientEmail !== guardianEmail : false;
    if (isOverride && !body.overrideReason?.trim()) {
      return jsonResponse({ error: "overrideReason is required when recipient differs from guardian email" }, 400);
    }

    const waiverDeadline = engagement.waiver_deadline as string | null;
    // The link lasts until the form deadline, or 7 days when there is none or it has already
    // passed. Bug 23 Dec 2026: a link sent after the deadline (before the 6-hourly job had kept
    // the paid place) was already expired when the parent opened it.
    const nowSec = Math.floor(Date.now() / 1000);
    const deadlineSec = waiverDeadline ? Math.floor(new Date(waiverDeadline).getTime() / 1000) : 0;
    const expireAt = deadlineSec > nowSec ? deadlineSec : nowSec + 7 * 24 * 3600;

    const wt = await signWaiverToken(service, {
      eid: engagement.id as string,
      tid: tenantId,
      em: recipientEmail,
      exp: expireAt,
    });

    // The client's link opens on their studio's own address, never the platform's.
    const appBaseUrl = await tenantBaseUrlFor(service, tenantId);
    const signUrl = `${appBaseUrl}/enrol/complete?engagementId=${encodeURIComponent(engagement.id as string)}&wt=${encodeURIComponent(wt)}`;

    const sender = (() => {
      try {
        return resolveTenantSender(tenant as unknown as TenantSenderInput);
      } catch {
        return null;
      }
    })();
    // The client's email goes in the client's own language.
    const language = await resolveEmailLanguage(service, {
      tenantId,
      personId: engagement.person_id as string,
      tenantDefault: tenant.language_default as string | null,
    });
    const own = ownWordsFor((tenant as { email_texts?: unknown } | null)?.email_texts, "waiver_link", language);
    // A child's place: name the child, as the automatic reminders do ("Kita 3-5 for Tamar").
    const isChild = !!resolvedRecipient && resolvedRecipient.personId !== engagement.person_id;
    const plainClassName = (offering?.name as string | null) ?? "your class";
    const className = isChild && offering?.name
      ? classForChild(offering.name as string, student.name as string, language)
      : plainClassName;

    let emailSent = false;
    let emailError: string | null = null;

    if (!sender) {
      emailError = "Sender email is not configured";
    } else {
      try {
        // The first email for this form, never "A reminder" (#1319).
        const firstWords = firstSendWaiverWords({
          language,
          vertical: (tenant as { skin?: string | null }).skin ?? null,
          healthDeclarations: (tenant as { health_declaration?: boolean | null }).health_declaration ?? null,
          studio: tenant.name as string,
          item: className,
          ownMessage: own.message,
        });
        await sendRenderedEmail({
          to: recipientEmail,
          history: { client: service, tenantId, loggedAs: "waiver_link", personId: engagement.person_id as string, variables: { engagement_id: engagement.id } },
          from: sender.from,
          replyTo: sender.replyTo,
          subject: firstWords.subject,
          renderInput: {
            templateName: EMAIL_TEMPLATE_NAMES.WAIVER_REMINDER,
            language,
            vertical: (tenant as { skin?: string | null }).skin ?? null,
            healthDeclarations: (tenant as { health_declaration?: boolean | null }).health_declaration ?? null,
            schoolName: tenant.name as string,
            tenantColors: {
              primary_color: tenant.primary_color as string | null,
              accent_color: tenant.accent_color as string | null,
            },
            variables: {
              recipientName: guardianName,
              className,
              signUrl,
              // Never a date that has already passed.
              deadlineDate: deadlineSec > nowSec ? (waiverDeadline ?? undefined) : new Date(expireAt * 1000).toISOString(),
              isUrgent: false,
              // The studio's own words, in the client's language (owner, 17 Dec 2026).
              ownMessage: firstWords.message,
              ownSignoff: own.signoff,
            },
          },
        });
        emailSent = true;
      } catch (mailErr) {
        emailError = mailErr instanceof Error ? mailErr.message : "Email delivery failed";
      }
    }

    await service.from("audit_log").insert({
      tenant_id: tenantId,
      actor_id: profile.id,
      actor_email: profile.email as string | null,
      action: "admin.waiver_link_sent",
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
      signUrl,
      emailSent,
      ...(emailError ? { warning: emailError } : {}),
    });
  } catch (err) {
    console.error("[send-admin-waiver-link]", err);
    return internalError("send-admin-waiver-link", err);
  }
}));
