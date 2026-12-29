import { studioWordsOf } from "../_shared/email-dist/config/studio-words.js";
import { z } from "npm:zod@4.6.7";
import { corsHeaders, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { resolveTenantSender, TENANT_SENDER_COLUMNS, type TenantSenderInput } from "../_shared/notification-from.ts";
import { sendHtmlEmail } from "../_shared/email-client.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import {
  classLinkUrl,
  enrolLinkUrl,
  enrolReminderEmail,
  formLinkEmail,
  MAX_LINK_CLASSES,
  STUDIO_LINK_PATHS,
  studioLinkEmail,
  websiteInstructionsEmail,
} from "../_shared/email-dist/leadShare.js";
import { parseEmailTexts } from "../_shared/email-dist/emailTexts.js";
import { leadFormIsOpen } from "../_shared/email-dist/leadForm.js";
import {
  LEAD_LINK_ACTIONS,
  leadLinkLimitError,
  normaliseRecipient,
  RECIPIENT_COOLDOWN_MINUTES,
  tenantLimitFor,
} from "../_shared/crm-contract/lead-link-guard.ts";
import { INVITE_TTL_DAYS, inviteTokenHash, inviteUrl, newInviteToken } from "../_shared/lead-form-invite.ts";
import { studioDate } from "../_shared/email-dist/studioTime.js";
import { languageOf } from "../_shared/email-dist/i18n/languages.js";

/**
 * send-lead-form-link — a studio admin emails, from the studio:
 *   kind "form":             its enquiry form link to one person (tagged src=direct)
 *   kind "web_instructions": the embed code + steps to whoever runs its website
 *   kind "class_link":       its class list (/classes) to a lead, the next step for class studios
 *   kind "booking_link":     its booking page (/book) to a lead, the next step for appointments
 *   kind "enrol_reminder":   a reminder to enrol, with the enrol link (one chosen class: straight
 *                            into enrolment with it picked), to a client or a lead
 * (docs/plans/LEADS.md, 2c-ii).
 *
 * The email is built here from fixed templates (packages/shared/src/leadShare.ts):
 * the admin supplies only the recipient and an optional first name, so the
 * platform cannot be used to send arbitrary text. Reply-To is the studio's
 * contact email. Rate-limited per studio and per recipient, and logged in
 * audit_log. Sending the link creates no lead and implies no consent: the
 * person becomes a lead only by filling in the form.
 */

const bodySchema = z.object({
  kind: z.enum(["form", "web_instructions", "class_link", "booking_link", "enrol_reminder"]),
  email: z.string().max(254),
  name: z.string().max(80).nullable().optional(),
  lang: z.enum(["en", "he"]).nullable().optional(),
  /** A named form (/f/<slug>) instead of the general /inquire form; kind "form" only. */
  formSlug: z.string().max(40).nullable().optional(),
  /** kind "class_link" / "enrol_reminder": the classes the admin chose; the link shows just those, the email names them. */
  offeringIds: z.array(z.string().uuid()).max(MAX_LINK_CLASSES).nullable().optional(),
});

Deno.serve(withMonitoring("send-lead-form-link", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("authorization") ?? "").replace("Bearer ", "");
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

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await req.json());
  } catch {
    return jsonResponse({ error: "Invalid payload" }, 400);
  }
  const recipient = normaliseRecipient(body.email);
  if (!recipient) return jsonResponse({ error: "invalid_email" }, 400);

  const tenantId = profile.tenant_id as string;
  const action = LEAD_LINK_ACTIONS[body.kind];

  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const cooldownStart = new Date(Date.now() - RECIPIENT_COOLDOWN_MINUTES * 60 * 1000).toISOString();
  const tenantLimit = tenantLimitFor(body.kind);
  const { count: tenantCount } = await service
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .in("action", tenantLimit.actions)
    .gte("created_at", hourAgo);
  const { count: recipientCount } = await service
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId)
    .eq("action", action)
    .eq("after_state->>recipient_email", recipient)
    .gte("created_at", cooldownStart);
  const limited = leadLinkLimitError({
    sentByTenantLastHour: tenantCount ?? 0,
    sentToRecipientRecently: (recipientCount ?? 0) > 0,
    hourlyLimit: tenantLimit.limit,
  });
  if (limited) return jsonResponse({ error: limited }, 429);

  const { data: tenant } = await service
    .from("tenants")
    .select(`id, name, language_default, primary_color, email_texts, skin, labels, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", tenantId)
    .single();
  if (!tenant) return jsonResponse({ error: "Tenant not found" }, 404);

  const rootDomain = Deno.env.get("APP_ROOT_DOMAIN")?.trim();
  if (!rootDomain) return jsonResponse({ error: "APP_ROOT_DOMAIN is not configured" }, 500);
  const formOrigin = `https://${tenant.subdomain}.${rootDomain}`;
  const lang = body.lang ?? languageOf(tenant.language_default);
  const studio = (tenant.name as string) || (tenant.subdomain as string);

  let formPath = "/inquire";
  let formId: string | null = null;
  if (body.kind === "form" && body.formSlug) {
    const { data: form } = await service
      .from("lead_forms")
      .select("id, slug, active, ends_on")
      .eq("tenant_id", tenantId)
      .eq("slug", body.formSlug.trim().toLowerCase())
      .maybeSingle();
    if (!form) return jsonResponse({ error: "unknown_form" }, 404);
    if (!leadFormIsOpen(form as { active: boolean; ends_on: string | null }, studioDate())) {
      return jsonResponse({ error: "form_closed" }, 409);
    }
    formPath = `/f/${form.slug}`;
    formId = (form as { id: string }).id;
  }

  // The link prefills the form with the name and email typed here: a random
  // token in the URL fragment (never the details themselves); only its hash is
  // stored. If it can't be stored, the link still works without the prefill.
  let formUrl = `${formOrigin}${formPath}?src=direct`;
  if (body.kind === "form") {
    const token = newInviteToken();
    const { error: inviteError } = await service.from("lead_form_invites").insert({
      tenant_id: tenantId,
      token_hash: await inviteTokenHash(token),
      recipient_email: recipient,
      recipient_name: body.name?.trim() || null,
      form_id: formId,
      created_by: profile.id,
      expires_at: new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString(),
    });
    if (inviteError) console.error("send-lead-form-link: invite not stored", inviteError.message);
    else formUrl = inviteUrl(formUrl, token);
  }

  // Chosen classes: only this studio's classes, in the order chosen.
  type ChosenClass = { id: string; name: string; season_id: string | null };
  let chosenClasses: ChosenClass[] = [];
  if ((body.kind === "class_link" || body.kind === "enrol_reminder") && body.offeringIds?.length) {
    const { data: rows } = await service
      .from("offerings")
      .select("id, name, season_id")
      .in("id", body.offeringIds)
      .eq("tenant_id", tenantId)
      .eq("offering_type", "class");
    const byId = new Map(((rows ?? []) as ChosenClass[]).map((r) => [r.id, r]));
    chosenClasses = body.offeringIds.map((id) => byId.get(id)).filter((r): r is ChosenClass => !!r);
    if (chosenClasses.length === 0) return jsonResponse({ error: "unknown_class" }, 404);
  }

  const studioLinkUrl = body.kind === "class_link"
    ? classLinkUrl(formOrigin, chosenClasses.map((c) => c.id))
    : body.kind === "booking_link"
    ? `${formOrigin}${STUDIO_LINK_PATHS[body.kind]}`
    : body.kind === "enrol_reminder"
    ? enrolLinkUrl(formOrigin, chosenClasses)
    : null;
  const email = body.kind === "enrol_reminder"
    ? enrolReminderEmail({
      studio,
      recipientName: body.name ?? null,
      url: studioLinkUrl as string,
      colour: tenant.primary_color as string | null,
      classNames: chosenClasses.map((c) => c.name),
      // The studio's own words, when it wrote some (owner, 16 and 17 Dec 2026).
      words: parseEmailTexts(tenant.email_texts, "enrol_reminder"),
    })
    : body.kind === "form"
    ? formLinkEmail({
      studio,
      recipientName: body.name ?? null,
      formUrl,
      lang,
      colour: tenant.primary_color as string | null,
      words: parseEmailTexts(tenant.email_texts, "form_link"),
    })
    : body.kind === "class_link" || body.kind === "booking_link"
    ? studioLinkEmail({
      studio,
      recipientName: body.name ?? null,
      url: studioLinkUrl as string,
      kind: body.kind,
      lang,
      colour: tenant.primary_color as string | null,
      classNames: chosenClasses.map((c) => c.name),
      // The studio's own words, when it wrote some (owner, 17 Dec 2026).
      words: parseEmailTexts(tenant.email_texts, body.kind),
      studioWords: studioWordsOf(tenant),
    })
    : websiteInstructionsEmail({ studio, formOrigin, lang });

  let outcome: "sent" | "email_failed" = "sent";
  let externalId: string | null = null;
  try {
    const sender = resolveTenantSender(tenant as unknown as TenantSenderInput);
    const sent = await sendHtmlEmail({
      to: recipient,
      from: sender.from,
      replyTo: sender.replyTo,
      subject: email.subject,
      html: email.html,
      text: email.text,
    });
    externalId = sent.id ?? null;
  } catch (err) {
    console.error("send-lead-form-link: email failed", err);
    outcome = "email_failed";
  }

  await service.from("audit_log").insert({
    tenant_id: tenantId,
    actor_id: profile.id,
    actor_email: profile.email as string | null,
    action,
    entity_type: "lead_form",
    after_state: {
      recipient_email: recipient,
      kind: body.kind,
      lang,
      outcome,
      src: body.kind === "form" ? "direct" : null,
      form: body.kind === "form" ? formPath : null,
      link: studioLinkUrl,
    },
  });
  if (outcome === "sent") {
    await service.from("notification_log").insert({
      tenant_id: tenantId,
      recipient_email: recipient,
      channel: "email",
      template_name: body.kind === "form"
        ? "lead_form_link"
        : body.kind === "web_instructions"
        ? "lead_form_web_instructions"
        : body.kind === "enrol_reminder"
        ? "enrol_reminder"
        : `lead_${body.kind}`,
      subject: email.subject,
      external_msg_id: externalId,
      status: "sent",
    });
  }

  return outcome === "sent" ? jsonResponse({ ok: true }) : jsonResponse({ error: "email_failed" }, 502);
}));
