import { studioWordsOf } from "../_shared/email-dist/config/studio-words.js";
import { isPhotographerEmailKey } from "../_shared/photographer-emails/render.ts";
import { applyBlastSelection, validPersonIds } from "./blast-selection.ts";
import { ownWordsFor } from "../_shared/email-dist/emailTexts.js";
import { senderCopyAddress, senderCopyNote } from "./sender-copy.ts";
import { leadsWhoAgreedToNews } from "../_shared/crm-contract/lead-marketing-consent.ts";
import { buildMarketingFooter, loadMarketingFooterContext, withAdvertisementPrefix } from "../_shared/marketing.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import {
  isSupportedEmailTemplate,
  sendRenderedEmail,
  EMAIL_TEMPLATE_NAMES,
} from "../_shared/email-send.ts";
import {
  getEmailTemplateOverrides,
  getTenantEmailConfig,
} from "../_shared/tenant-email.ts";
import {
  resolveTenantSender,
  type TenantSenderInput,
} from "../_shared/notification-from.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { resolveEmailLanguage } from "../_shared/resolve-email-language.ts";
import { directionOf } from "../_shared/email-dist/i18n/languages.js";
import { tenantBaseUrlFor } from "../_shared/tenant-url.ts";
import { runSavedEmailSends } from "../_shared/saved-email-send.ts";

interface NotificationPayload {
  tenantId: string;
  recipientId?: string;
  recipientType?: "person";
  recipientEmail?: string;
  recipientPhone?: string;
  templateName: string;
  channel: "email" | "whatsapp" | "voice";
  variables?: Record<string, unknown>;
}

interface AdminBlastPayload {
  mode: "admin_blast";
  tenantId: string;
  /**
   * 'leads' = the studio's open leads (people who asked to hear from it).
   * 'people' = the clients the admin ticked (personIds), from the clients table
   * or a client's own page; each reaches their family's contact.
   */
  scope: "all" | "everyone" | "level" | "class" | "account" | "leads" | "people";
  personIds?: string[];
  categoryId?: string;
  offeringId?: string;
  accountId?: string;
  recipientQuery?: string;
  selectedPersonIds?: string[];
  /** The emails the admin left ticked in the recipient list. */
  selectedRecipientEmails?: string[];
  subject: string;
  body: string;
  /**
   * 'marketing' = an advertisement under Communications Law §30A: sent only to
   * people (and leads) who opted in to email marketing, subject starts with "פרסומת",
   * footer carries the studio's details and a one-click unsubscribe link.
   * Default 'service' (class, schedule and payment updates).
   */
  purpose?: "service" | "marketing";
}

interface BlastRecipientRow {
  recipient_email: string;
  recipient_name: string | null;
  /** Null for a lead (no person record). */
  person_id: string | null;
  account_member_id: string | null;
}

interface TenantConfig {
  id: string;
  name: string;
  locale: string;
  dir: "ltr" | "rtl";
  primary_color?: string;
  accent_color?: string;
  // Sender identity. Optional because the fallback paths below cannot supply it —
  // when absent, resolveTenantSender() throws and the send is recorded as failed,
  // which is correct: a wrong From is worse than no email.
  subdomain?: string;
  contact_email?: string;
  from_email?: string | null;
  from_email_verified_at?: string | null;
}

interface EmailSendResponse {
  id: string;
  from: string;
  to: string;
  created_at: string;
}

interface TwilioVerifyResponse {
  sid: string;
  account_sid: string;
  to: string;
  channel: string;
  status: string;
  date_created: string;
}

interface EmailSendResponse {
  id: string;
  from: string;
  to: string;
  created_at: string;
}

interface TwilioVerifyResponse {
  sid: string;
  account_sid: string;
  to: string;
  channel: string;
  status: string;
  date_created: string;
}

Deno.serve(withMonitoring("send-notification", async (req: Request) => {
  const options = handleOptions(req);
  if (options) return options;

  try {
    if (req.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    const rawBody = await req.json();

    if (rawBody?.mode === "admin_blast") {
      const service = createServiceClient();
      return await handleAdminAnnouncementBlast(
        service,
        rawBody as AdminBlastPayload,
        req,
      );
    }

    if (rawBody?.mode === "saved_emails") {
      return await handleSavedEmails(createServiceClient(), req);
    }

    const payload: NotificationPayload = rawBody;

    if (
      !payload.tenantId ||
      !payload.templateName ||
      !payload.channel
    ) {
      return jsonResponse({ error: "Missing required fields" }, 400);
    }

    const service = createServiceClient();

    if (payload.templateName === EMAIL_TEMPLATE_NAMES.ENROLMENT_AGE_REVIEW_REQUESTED) {
      return await handleAgeReviewRequestedNotification(service, payload);
    }

    const auth = await requireAuthUser(req);
    if ("error" in auth) {
      return jsonResponse({ error: auth.error }, auth.status);
    }

    const { data: profile, error: profileError } = await service
      .from("user_profiles")
      .select("tenant_id, role")
      .eq("id", auth.user.id)
      .single();

    if (profileError || !profile?.tenant_id) {
      return jsonResponse({ error: "User profile not found" }, 403);
    }

    const roles = (profile.role ?? []) as string[];
    const canSend =
      roles.includes("tenant_admin") ||
      roles.includes("staff") ||
      roles.includes("super_admin");

    if (!canSend) {
      return jsonResponse({ error: "Not authorized to send notifications" }, 403);
    }

    if (payload.tenantId !== profile.tenant_id) {
      return jsonResponse({ error: "Tenant mismatch" }, 403);
    }

    // Validate recipient contact info
    if (
      !payload.recipientEmail &&
      !payload.recipientPhone &&
      !payload.recipientId
    ) {
      return jsonResponse(
        {
          error: "Must provide recipientEmail, recipientPhone, or recipientId",
        },
        400,
      );
    }
    const twilioAccountSid = Deno.env.get("TWILIO_ACCOUNT_SID")!;
    const twilioAuthToken = Deno.env.get("TWILIO_AUTH_TOKEN")!;
    const twilioPhoneNumber = Deno.env.get("TWILIO_PHONE_NUMBER")!;

    const supabase = service;

    let externalMsgId: string | null | undefined;
    let status: "sent" | "failed" = "sent";
    let failureReason: string | undefined;

    // Route by channel
    if (payload.channel === "email") {
      if (!payload.recipientEmail) {
        failureReason = "No email address provided";
        status = "failed";
      } else {
        // Send via Resend
        try {
          const tenantConfig = await getTenantConfig(supabase, payload.tenantId);

          console.log(
            `[EMAIL] Sending ${payload.templateName} to ${payload.recipientEmail} (tenant: ${tenantConfig.name})`,
          );

          const sender = resolveTenantSender(tenantConfig as unknown as TenantSenderInput);

          if (!isSupportedEmailTemplate(payload.templateName)) {
            failureReason = `Unsupported email template: ${payload.templateName}`;
            status = "failed";
          } else {
            const tenant = await getTenantEmailConfig(
              supabase,
              payload.tenantId,
            );
            // The client's email goes in the client's own language.
            const language = await resolveEmailLanguage(supabase, {
              tenantId: payload.tenantId,
              email: payload.recipientEmail,
              tenantDefault: tenant.language,
            });
            const overrides = await getEmailTemplateOverrides(
              supabase,
              payload.tenantId,
              payload.templateName,
              language,
            );

            const variables = { ...((payload.variables ?? {}) as Record<string, unknown>) };
            // The studio's own words come only from its saved words, never from the request
            // (owner, 17 Dec 2026: only the message is editable, in Edit email text).
            delete variables.ownMessage;
            delete variables.ownSignoff;
            delete variables.ownMessageBeforeIntro;
            if (payload.templateName === "quote_sent") {
              const own = ownWordsFor(
                (tenantConfig as { email_texts?: unknown } | null)?.email_texts,
                "quote",
                language,
              );
              variables.ownMessage = own.message;
              variables.ownSignoff = own.signoff;
            }

            const result = await sendRenderedEmail({
              to: payload.recipientEmail,
              from: sender.from,
              replyTo: sender.replyTo,
              subject:
                typeof variables.subject === "string"
                  ? variables.subject
                  : undefined,
              renderInput: {
                templateName: payload.templateName,
                language,
                schoolName: tenant.name,
                tenantColors: {
                  primary_color: tenant.primary_color,
                  accent_color: tenant.accent_color,
                },
                stringOverrides: overrides,
                // Quotes and the other project emails: the studio's own word for its work.
                vertical: isPhotographerEmailKey(payload.templateName)
                  ? (tenantConfig as { skin?: string | null } | null)?.skin ?? null
                  : null,
                studioWords: studioWordsOf(tenantConfig as { skin?: unknown; labels?: unknown } | null),
                variables,
              },
            });

            externalMsgId = result.id;
            status = "sent";
          }
        } catch (error) {
          failureReason = error instanceof Error ? error.message : "Unknown error";
          status = "failed";
        }
      }
    } else if (payload.channel === "whatsapp") {
      if (!payload.recipientPhone) {
        failureReason = "No phone number provided";
        status = "failed";
      } else {
        // Send via Twilio Verify or WhatsApp Business API
        try {
          const templateSid = await getTemplateSid(
            supabase,
            payload.tenantId,
            "whatsapp",
            payload.templateName
          );

          if (!templateSid) {
            failureReason = `Template ${payload.templateName} not found or not approved`;
            status = "failed";
          } else {
            // Call Twilio API to send WhatsApp message
            const authString = btoa(`${twilioAccountSid}:${twilioAuthToken}`);
            const whatsappResponse = await fetch(
              `https://api.twilio.com/2010-04-01/Accounts/${twilioAccountSid}/Messages.json`,
              {
                signal: AbortSignal.timeout(20_000), // No answer in time: saved as failed, like any failed send.
                method: "POST",
                headers: {
                  "Authorization": `Basic ${authString}`,
                  "Content-Type": "application/x-www-form-urlencoded",
                },
                body: new URLSearchParams({
                  "From": twilioPhoneNumber,
                  "To": payload.recipientPhone,
                  "ContentSid": templateSid,
                  // Add variables if needed
                }).toString(),
              }
            );

            if (!whatsappResponse.ok) {
              const error = await whatsappResponse.json();
              failureReason = error.message || "WhatsApp send failed";
              status = "failed";
            } else {
              const result = await whatsappResponse.json();
              externalMsgId = result.sid;
              status = "sent";
            }
          }
        } catch (error) {
          failureReason = error instanceof Error ? error.message : "Unknown error";
          status = "failed";
        }
      }
    } else if (payload.channel === "voice") {
      // Future: voice call implementation
      failureReason = "Voice channel not yet implemented";
      status = "failed";
    }

    // Log notification attempt
    try {
      const { error: logInsertError } = await supabase.from("notification_log").insert({
        tenant_id: payload.tenantId,
        recipient_person_id:
          payload.recipientType === "person" ? payload.recipientId : null,
        recipient_email: payload.recipientEmail,
        recipient_phone: payload.recipientPhone,
        channel: payload.channel,
        template_name: payload.templateName,
        variables: payload.variables,
        external_msg_id: externalMsgId,
        status: status,
        failure_reason: failureReason,
        sent_at: new Date().toISOString(),
      });
      if (logInsertError) console.error("Failed to log notification:", logInsertError.message);
    } catch (logError) {
      console.error("Failed to log notification:", logError);
      // Don't fail the response if logging fails
    }

    return jsonResponse(
      {
        success: status === "sent",
        externalMsgId,
        status,
        failureReason,
      },
      status === "sent" ? 200 : 400,
    );
  } catch (error) {
    console.error("Notification error:", error);
    return jsonResponse(
      {
        error: error instanceof Error ? error.message : "Unknown error",
      },
      500,
    );
  }
}));

/**
 * Helper: Get tenant configuration for email sending
 * Loads colors and language from tenants table
 * Computes locale and direction from language_default
 * Returns defaults if tenant not found
 */
async function getTenantConfig(
  supabase: SupabaseClient,
  tenantId: string
): Promise<TenantConfig> {
  try {
    const { data, error } = await supabase
      .from("tenants")
      .select('*')
      .eq("id", tenantId)
      .single();

    if (error || !data) {
      console.warn(`Tenant ${tenantId} not found, using defaults`);
      return {
        id: tenantId,
        name: "School",
        locale: "en",
        dir: "ltr",
        primary_color: "#2563eb",
        accent_color: "#dc2626",
      };
    }

    // Compute locale and dir from language_default (they are no longer stored)
    const language_default = data.language_default || "en";
    const country = data.country || "IL";
    const locale = language_default === "he" ? `he-${country}` : `en-${country}`;
    const dir = directionOf(language_default);

    return {
      id: data.id,
      name: data.name,
      locale,
      dir,
      primary_color: data.primary_color || "#2563eb",
      accent_color: data.accent_color || "#dc2626",
      subdomain: data.subdomain,
      contact_email: data.contact_email,
      from_email: data.from_email,
      from_email_verified_at: data.from_email_verified_at,
    };
  } catch (error) {
    console.error("Error fetching tenant config:", error);
    // Fail safe: return defaults if DB is down
    return {
      id: tenantId,
      name: "School",
      locale: "en",
      dir: "ltr",
      primary_color: "#2563eb",
      accent_color: "#dc2626",
    };
  }
}

/**
 * Helper: Get template SID from tenant_notification_templates
 */
async function getTemplateSid(
  supabase: SupabaseClient,
  tenantId: string,
  channel: string,
  templateName: string
): Promise<string | null> {
  try {
    const { data } = await supabase
      .from("tenant_notification_templates")
      .select('*')
      .eq("tenant_id", tenantId)
      .eq("channel", channel)
      .eq("template_name", templateName)
      .eq("status", "approved")
      .single();

    if (channel === "whatsapp") {
      return data?.twilio_content_sid || null;
    } else if (channel === "email") {
      return data?.email_template_id || null;
    }
    return null;
  } catch {
    return null;
  }
}

async function handleAgeReviewRequestedNotification(
  service: SupabaseClient,
  payload: NotificationPayload,
): Promise<Response> {
  if (payload.channel !== "email") {
    return jsonResponse({ error: "Age review requested notifications support email only" }, 400);
  }

  const variables = payload.variables ?? {};
  const engagementId = typeof variables.engagementId === "string" ? variables.engagementId : "";
  if (!engagementId) {
    return jsonResponse({ error: "engagementId is required" }, 400);
  }

  const { data: engagement, error: engagementError } = await service
    .from("engagements")
    .select("id, tenant_id, status, created_at")
    .eq("id", engagementId)
    .eq("tenant_id", payload.tenantId)
    .maybeSingle();

  if (engagementError || !engagement) {
    return jsonResponse({ error: "Engagement not found" }, 404);
  }

  if (engagement.status !== "admin_review") {
    return jsonResponse({ error: "Engagement is not pending age review" }, 409);
  }

  const createdAt = new Date(engagement.created_at as string).getTime();
  if (Date.now() - createdAt > 15 * 60 * 1000) {
    return jsonResponse({ error: "Review notification window expired" }, 409);
  }

  const { data: admins } = await service
    .from("user_profiles")
    .select("email, role")
    .eq("tenant_id", payload.tenantId)
    .eq("is_platform_support", false)
    .not("email", "is", null);

  const adminEmails = (admins ?? [])
    .filter((row) => {
      const roles = Array.isArray(row.role) ? row.role as string[] : [];
      return roles.includes("tenant_admin") || roles.includes("super_admin");
    })
    .map((row) => (row.email as string).trim().toLowerCase())
    .filter(Boolean);

  if (adminEmails.length === 0) {
    return jsonResponse({ error: "No admin recipients configured" }, 400);
  }

  // The studio's own address, where its admins are signed in.
  const appBaseUrl = await tenantBaseUrlFor(service, payload.tenantId);
  const reviewUrl = `${appBaseUrl}/admin/students?engagement=${encodeURIComponent(engagementId)}`;

  const tenant = await getTenantEmailConfig(service, payload.tenantId);
  const language = tenant.language;
  const overrides = await getEmailTemplateOverrides(
    service,
    payload.tenantId,
    payload.templateName,
    language,
  );

  const sender = resolveTenantSender(tenant as unknown as TenantSenderInput);

  let sentCount = 0;
  let lastExternalId: string | null | undefined;
  let failureReason: string | undefined;

  for (const recipientEmail of adminEmails) {
    try {
      const result = await sendRenderedEmail({
        to: recipientEmail,
        from: sender.from,
        replyTo: sender.replyTo,
        renderInput: {
          templateName: EMAIL_TEMPLATE_NAMES.ENROLMENT_AGE_REVIEW_REQUESTED,
          language,
          schoolName: tenant.name,
          tenantColors: {
            primary_color: tenant.primary_color,
            accent_color: tenant.accent_color,
          },
          stringOverrides: overrides,
          variables: {
            ...variables,
            reviewUrl,
          },
        },
      });
      lastExternalId = result.id;
      sentCount += 1;
    } catch (error) {
      failureReason = error instanceof Error ? error.message : "Unknown error";
    }
  }

  try {
    const { error: logInsertError } = await service.from("notification_log").insert({
      tenant_id: payload.tenantId,
      recipient_email: adminEmails.join(","),
      channel: "email",
      template_name: payload.templateName,
      variables: { ...variables, reviewUrl, adminRecipientCount: adminEmails.length },
      external_msg_id: lastExternalId,
      status: sentCount > 0 ? "sent" : "failed",
      failure_reason: sentCount > 0 ? null : failureReason,
      sent_at: new Date().toISOString(),
    });
    if (logInsertError) console.error("Failed to log age review notification:", logInsertError.message);
  } catch (logError) {
    console.error("Failed to log age review notification:", logError);
  }

  if (sentCount === 0) {
    return jsonResponse({ success: false, status: "failed", failureReason }, 400);
  }

  return jsonResponse({
    success: true,
    status: "sent",
    externalMsgId: lastExternalId,
    sentCount,
  });
}

/**
 * Platform > Emails to studios: the owner pressed Send, so what is waiting starts now rather than with
 * the next hourly run. Who gets it was settled in the database by platform_send_saved_email.
 */
async function handleSavedEmails(service: SupabaseClient, req: Request): Promise<Response> {
  const auth = await requireAuthUser(req);
  if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status);
  const { data: profile, error } = await service.from("user_profiles").select("role").eq("id", auth.user.id).single();
  if (error || !((profile?.role ?? []) as string[]).includes("super_admin")) return jsonResponse({ error: "Forbidden" }, 403);
  return jsonResponse(await runSavedEmailSends(service));
}

async function handleAdminAnnouncementBlast(
  service: SupabaseClient,
  payload: AdminBlastPayload,
  _req: Request,
): Promise<Response> {
  const auth = await requireAuthUser(_req);
  if ("error" in auth) {
    return jsonResponse({ error: auth.error }, auth.status);
  }

  const { data: profile, error: profileError } = await service
    .from("user_profiles")
    .select("tenant_id, role")
    .eq("id", auth.user.id)
    .single();

  if (profileError || !profile?.tenant_id) {
    return jsonResponse({ error: "User profile not found" }, 403);
  }

  const roles = (profile.role ?? []) as string[];
  const canBlast =
    roles.includes("tenant_admin") || roles.includes("super_admin");

  if (!canBlast) {
    return jsonResponse({ error: "Not authorized to send notification blasts" }, 403);
  }

  if (payload.tenantId !== profile.tenant_id) {
    return jsonResponse({ error: "Tenant mismatch" }, 403);
  }

  const subject = payload.subject?.trim() ?? "";
  const body = payload.body?.trim() ?? "";

  if (subject.length < 1 || subject.length > 200) {
    return jsonResponse({ error: "Subject must be 1–200 characters" }, 400);
  }

  if (body.length < 1 || body.length > 5000) {
    return jsonResponse({ error: "Body must be 1–5000 characters" }, 400);
  }

  if (payload.scope === "level" && !payload.categoryId) {
    return jsonResponse({ error: "categoryId required for level scope" }, 400);
  }

  if (payload.scope === "class" && !payload.offeringId) {
    return jsonResponse({ error: "offeringId required for class scope" }, 400);
  }

  if (payload.scope === "account" && !payload.accountId) {
    return jsonResponse({ error: "accountId required for account scope" }, 400);
  }

  const personIds = payload.scope === "people" ? validPersonIds(payload.personIds) : null;
  if (payload.scope === "people" && !personIds) {
    return jsonResponse({ error: "personIds required for people scope (1-500 ids)" }, 400);
  }

  const recipientQuery = payload.recipientQuery?.trim() ?? "";

  const { data: recipients, error: resolveError } = personIds
    ? await service.rpc("resolve_people_blast_recipients", {
      p_tenant_id: payload.tenantId,
      p_person_ids: personIds,
    })
    : await service.rpc(
      "resolve_notification_blast_recipients",
      {
        p_tenant_id: payload.tenantId,
        p_scope: payload.scope,
        p_category_id: payload.scope === "level" ? payload.categoryId : null,
        p_offering_id: payload.scope === "class" ? payload.offeringId : null,
        p_account_id: payload.scope === "account" ? payload.accountId : null,
        p_recipient_query: recipientQuery || null,
      },
    );

  if (resolveError) {
    return jsonResponse({ error: resolveError.message }, 400);
  }

  let rows = (recipients ?? []) as BlastRecipientRow[];

  const selected = applyBlastSelection(rows, payload);
  if ("error" in selected) {
    return jsonResponse({ error: selected.error }, 400);
  }
  rows = selected.rows;

  const marketing = payload.purpose === "marketing";
  // News and offers to leads go only to leads whose latest answer is yes (consent_records).
  let leadIdByEmail = new Map<string, string>();
  if (marketing && payload.scope === "leads" && rows.length > 0) {
    leadIdByEmail = await leadsWhoAgreedToNews(service, payload.tenantId, rows.map((row) => row.recipient_email));
    rows = rows.filter((row) => leadIdByEmail.has(row.recipient_email.trim().toLowerCase()));
    if (rows.length === 0) {
      return jsonResponse({ error: "No recipients have opted in to marketing email" }, 400);
    }
  } else if (marketing && rows.length > 0) {
    const { data: optedIn, error: optError } = await service.rpc("marketing_optins", {
      p_tenant_id: payload.tenantId,
      p_person_ids: rows.map((row) => row.person_id).filter((id): id is string => id !== null),
      p_kind: "marketing_email",
    });
    if (optError) {
      return jsonResponse({ error: optError.message }, 400);
    }
    const allowed = new Set((optedIn ?? []) as string[]);
    rows = rows.filter((row) => row.person_id !== null && allowed.has(row.person_id));
    if (rows.length === 0) {
      return jsonResponse({ error: "No recipients have opted in to marketing email" }, 400);
    }
  }

  if (rows.length > 500) {
    return jsonResponse({ error: "Too many recipients (max 500)" }, 400);
  }

  if (rows.length === 0) {
    return jsonResponse({ error: "No eligible recipients" }, 400);
  }

  const tenant = await getTenantEmailConfig(service, payload.tenantId);
  const language = tenant.language;
  const overrides = await getEmailTemplateOverrides(
    service,
    payload.tenantId,
    EMAIL_TEMPLATE_NAMES.ADMIN_ANNOUNCEMENT,
    language,
  );

  const sender = resolveTenantSender(tenant as unknown as TenantSenderInput);

  const marketingFooter = marketing ? await loadMarketingFooterContext(service, payload.tenantId) : null;
  const sendSubject = marketing ? withAdvertisementPrefix(subject) : subject;

  let sent = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const row of rows) {
    let externalMsgId: string | null = null;
    let status: "sent" | "failed" = "sent";
    let failureReason: string | null = null;

    try {
      const rowBody = marketingFooter
        ? body + (await buildMarketingFooter(service, marketingFooter, {
          tenantId: payload.tenantId,
          // Marketing rows are filtered above to people, or leads, who said yes.
          ...(payload.scope === "leads"
            ? { leadId: leadIdByEmail.get(row.recipient_email.trim().toLowerCase()) as string }
            : { personId: row.person_id as string }),
          language,
          studioName: tenant.name,
        }))
        : body;
      const result = await sendRenderedEmail({
        to: row.recipient_email,
        from: sender.from,
        replyTo: sender.replyTo,
        subject: sendSubject,
        renderInput: {
          templateName: EMAIL_TEMPLATE_NAMES.ADMIN_ANNOUNCEMENT,
          language,
          schoolName: tenant.name,
          tenantColors: {
            primary_color: tenant.primary_color,
            accent_color: tenant.accent_color,
          },
          stringOverrides: overrides,
          variables: {
            subject: sendSubject,
            body: rowBody,
            recipientName: row.recipient_name ?? undefined,
          },
        },
      });
      externalMsgId = result.id;
      sent += 1;
    } catch (error) {
      status = "failed";
      failureReason = error instanceof Error ? error.message : "Unknown error";
      failed += 1;
      if (errors.length < 10) {
        errors.push(`${row.recipient_email}: ${failureReason}`);
      }
    }

    try {
      const { error: logInsertError } = await service.from("notification_log").insert({
        tenant_id: payload.tenantId,
        recipient_person_id: row.person_id,
        recipient_account_member_id: row.account_member_id,
        recipient_email: row.recipient_email,
        channel: "email",
        template_name: EMAIL_TEMPLATE_NAMES.ADMIN_ANNOUNCEMENT,
        subject: sendSubject,
        body_preview: body.slice(0, 200),
        variables: { subject: sendSubject, body, purpose: marketing ? "marketing" : "service" },
        external_msg_id: externalMsgId,
        status,
        failure_reason: failureReason,
        sent_at: new Date().toISOString(),
      });
      if (logInsertError) console.error("Failed to log notification blast:", logInsertError.message);
    } catch (logError) {
      console.error("Failed to log notification blast:", logError);
    }
  }

  // One copy to the admin who sent it (not logged, so the Notifications
  // list and counts show only the real recipients). Never fails the send.
  let copySent = false;
  const copyTo = senderCopyAddress(
    auth.user.email,
    rows.map((row) => row.recipient_email),
    sent,
  );
  if (copyTo) {
    try {
      await sendRenderedEmail({
        to: copyTo,
        from: sender.from,
        replyTo: sender.replyTo,
        subject: sendSubject,
        renderInput: {
          templateName: EMAIL_TEMPLATE_NAMES.ADMIN_ANNOUNCEMENT,
          language,
          schoolName: tenant.name,
          tenantColors: {
            primary_color: tenant.primary_color,
            accent_color: tenant.accent_color,
          },
          stringOverrides: overrides,
          variables: {
            subject: sendSubject,
            body: `${senderCopyNote(language, sent)}\n\n${body}`,
          },
        },
      });
      copySent = true;
    } catch (copyError) {
      console.error("Failed to send the sender's copy:", copyError);
    }
  }

  return jsonResponse({
    sent,
    failed,
    total: rows.length,
    copySent,
    ...(errors.length > 0 ? { errors } : {}),
  });
}
