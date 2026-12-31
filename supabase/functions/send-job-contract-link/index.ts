/**
 * send-job-contract-link
 *
 * Admin emails a tokenised contract-signing link for a job ("shoot"). Reuses
 * the waiver-link stack: a WaiverToken scoped to the engagement + recipient,
 * the /enrol/complete signing page (get-waiver-engagement renders the active
 * consent template with the job's merge fields) and accept-waiver, which
 * stores the signed record on engagements.waiver_evidence_id.
 *
 * Authorization: Bearer <supabase session> (tenant admin)
 * Body: { engagementId, recipientEmail }
 */
import { corsHeaders, jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { ownWordsFor } from "../_shared/email-dist/emailTexts.js";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { resolveTenantSender, TENANT_SENDER_COLUMNS, type TenantSenderInput } from "../_shared/notification-from.ts";
import { EMAIL_TEMPLATE_NAMES, sendRenderedEmail } from "../_shared/email-send.ts";
import { loadJobContractContext } from "../_shared/job-contract.ts";
import {
  contractLinkBlocker,
  contractLinkWords,
  hasActiveContractTemplate,
  JOB_CONTRACT_EMAIL_LINK_TTL_SECONDS,
  mintJobContractSignLink,
} from "../_shared/jobs/contract-sign-link.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { resolveEmailLanguage } from "../_shared/resolve-email-language.ts";
import { tenantBaseUrlFor } from "../_shared/tenant-url.ts";
import { recordSentEmail } from "../_shared/sent-email-history.ts";

interface SendJobContractLinkBody {
  engagementId: string;
  recipientEmail: string;
}

Deno.serve(withMonitoring("send-job-contract-link", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    const token = (req.headers.get("authorization") ?? "").replace("Bearer ", "");
    if (!token) return jsonResponse({ error: "Missing authorization" }, 401);

    const service = createServiceClient();
    const { data: { user }, error: authError } = await service.auth.getUser(token);
    if (authError || !user) return jsonResponse({ error: "Unauthorized" }, 401);

    const { data: profile } = await service
      .from("user_profiles")
      .select("id, tenant_id, role")
      .eq("id", user.id)
      .single();
    if (!profile?.tenant_id) return jsonResponse({ error: "User has no tenant" }, 403);
    const roles = (profile.role as string[] | null) ?? [];
    if (!roles.includes("tenant_admin") && !roles.includes("super_admin")) {
      return jsonResponse({ error: "Forbidden" }, 403);
    }
    const tenantId = profile.tenant_id as string;

    const body = (await req.json().catch(() => null)) as SendJobContractLinkBody | null;
    const recipientEmail = body?.recipientEmail?.trim().toLowerCase() ?? "";
    if (!body?.engagementId || !recipientEmail || !recipientEmail.includes("@")) {
      return jsonResponse({ error: "engagementId and recipientEmail are required" }, 400);
    }

    // Rate limit: at most one link per job per minute (audit_log is the ledger).
    const oneMinuteAgo = new Date(Date.now() - 60 * 1000).toISOString();
    const { data: recent } = await service
      .from("audit_log")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("action", "admin.job_contract_link_sent")
      .eq("entity_type", "engagement")
      .eq("entity_id", body.engagementId)
      .gte("created_at", oneMinuteAgo)
      .limit(1)
      .maybeSingle();
    if (recent?.id) {
      return jsonResponse({ error: "Please wait before sending another contract link for this job." }, 429);
    }

    const { data: tenant } = await service
      .from("tenants")
      .select(`id, name, language_default, primary_color, accent_color, email_texts, ${TENANT_SENDER_COLUMNS}`)
      .eq("id", tenantId)
      .single();
    if (!tenant) return jsonResponse({ error: "Tenant not found" }, 404);
    // The client's email goes in the client's own language.
    const language = await resolveEmailLanguage(service, {
      tenantId,
      email: recipientEmail,
      tenantDefault: tenant.language_default as string | null,
    });
    const own = ownWordsFor((tenant as { email_texts?: unknown } | null)?.email_texts, "contract_link", language);

    const job = await loadJobContractContext(service, { tenantId, engagementId: body.engagementId, language });
    const blocker = contractLinkBlocker(job, await hasActiveContractTemplate(service, tenantId));
    if (blocker || !job) return jsonResponse({ error: blocker?.error ?? "Job not found" }, blocker?.status ?? 404);

    // The client's link opens on their studio's own address, never the platform's.
    const appBaseUrl = await tenantBaseUrlFor(service, tenantId);
    const link = await mintJobContractSignLink(service, {
      tenantId,
      engagementId: job.engagementId,
      email: recipientEmail,
      ttlSeconds: JOB_CONTRACT_EMAIL_LINK_TTL_SECONDS,
    });
    const expireAt = link.expiresAt;
    const signUrl = `${appBaseUrl}${link.path}`;

    const sender = (() => {
      try {
        return resolveTenantSender(tenant as unknown as TenantSenderInput);
      } catch {
        return null;
      }
    })();

    let emailSent = false;
    let emailError: string | null = null;
    if (!sender) {
      emailError = "Sender email is not configured";
    } else {
      try {
        const firstWords = contractLinkWords({ language, studio: tenant.name as string, item: job.fields.package, ownMessage: own.message });
        // The first contract email, never "A reminder" (#1319): the reminder shell with the
        // studio's words, else the standard words it sees in Edit words, and a first-send subject.
        await sendRenderedEmail({
          to: recipientEmail,
          from: sender.from,
          replyTo: sender.replyTo,
          subject: firstWords.subject,
          renderInput: {
            templateName: EMAIL_TEMPLATE_NAMES.WAIVER_REMINDER,
            language,
            // A shoot's document is always a contract, whatever the studio's vertical.
            vertical: "photographer",
            schoolName: tenant.name as string,
            tenantColors: {
              primary_color: tenant.primary_color as string | null,
              accent_color: tenant.accent_color as string | null,
            },
            variables: {
              recipientName: job.fields.client_name,
              className: job.fields.package,
              signUrl,
              deadlineDate: new Date(expireAt * 1000).toISOString(),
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

    // The studio's Notifications › History shows it, sent or failed (#1318).
    if (sender) {
      await recordSentEmail(service, {
        tenantId,
        to: recipientEmail,
        templateName: "contract_link",
        status: emailSent ? "sent" : "failed",
        failureReason: emailError,
        variables: { engagement_id: job.engagementId },
      });
    }

    // Audit: the recipient is also what get-waiver-engagement's token-email
    // check accepts (admin.enrolment_link_sent is the shape it reads), so log
    // both the job-specific action and the recipient grant.
    const nowIso = new Date().toISOString();
    await service.from("audit_log").insert([
      {
        tenant_id: tenantId,
        actor_id: user.id,
        action: "admin.job_contract_link_sent",
        entity_type: "engagement",
        entity_id: job.engagementId,
        after_state: { recipient_email: recipientEmail, email_sent: emailSent, email_error: emailError, sent_at: nowIso },
      },
      {
        tenant_id: tenantId,
        actor_id: user.id,
        action: "admin.enrolment_link_sent",
        entity_type: "engagement",
        entity_id: job.engagementId,
        after_state: { recipient_email: recipientEmail, purpose: "job_contract", sent_at: nowIso },
      },
    ]);

    if (!emailSent) {
      return jsonResponse({ error: emailError ?? "Email delivery failed", emailSent: false, signUrl }, 502);
    }
    return jsonResponse({ ok: true, emailSent: true, recipientEmail, expiresAt: new Date(expireAt * 1000).toISOString() });
  } catch (err) {
    console.error("[send-job-contract-link]", err);
    return internalError("send-job-contract-link", err);
  }
}));
