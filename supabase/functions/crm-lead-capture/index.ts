import { z } from "npm:zod@4.6.7";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { checkAndIncrementAttempt, normaliseContactPoint } from "../_shared/rate-limit.ts";
import { isAllowedCrmOrigin } from "../_shared/crm-contract/allowed-origin.ts";
import { normaliseCustomDomain } from "../_shared/tenant-url.ts";
import {
  channelFromSrc,
  LEAD_TENANT_COLUMNS,
  type LeadTenant,
  notifyTenantOfLead,
  shouldAlertStudio,
  writeInboundLead,
} from "../_shared/crm-contract/lead-ingest-core.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { buildLeadThankYou, parseLeadThankYou } from "../_shared/crm-contract/lead-thank-you.ts";
import { EMAIL_TEMPLATE_NAMES, sendRenderedEmail } from "../_shared/email-send.ts";
import { getTenantEmailConfig } from "../_shared/tenant-email.ts";
import { resolveTenantSender } from "../_shared/notification-from.ts";
import { verifyTurnstile } from "../_shared/turnstile.ts";
import { cleanInviteToken, inviteTokenHash } from "../_shared/lead-form-invite.ts";
import { leadCaptchaGate, noCheckLimitKey, normaliseCampaign } from "../_shared/crm-contract/lead-capture-guard.ts";
import { assessLeadSpam, filledTooFast } from "../_shared/crm-contract/lead-spam.ts";
import { enquiryUsesStudioEmail } from "../_shared/crm-contract/studio-own-email.ts";
import { startLeadTrial, type LeadTrialResult } from "../_shared/lead-trial.ts";
import { parseTrialConfig, trialOfferingId } from "../_shared/trial-reminders.ts";
import {
  asksForTrial,
  builtinSetting,
  formQuestions,
  leadContactProblem,
  leadFormIsOpen,
  leadFormKindFor,
  missingBuiltins,
  parseLeadFormConfig,
  questionsForForm,
  validateLeadAnswers,
} from "../_shared/email-dist/leadForm.js";
import { studioDate } from "../_shared/email-dist/studioTime.js";
import { languageOf, type Language } from "../_shared/email-dist/i18n/languages.js";

/**
 * crm-lead-capture — PUBLIC inquiry-form endpoint (step 2 of
 * docs/plans/crm-lead-capture-channels.md).
 *
 * One endpoint serves every tenant and every "social" channel: the tenant
 * site's /inquire form POSTs here, and the studio's capture links tag the
 * source (?src=instagram|linkedin|whatsapp) so the lead lands with its real
 * acquisition channel. Unknown/missing src is honestly `website`. The same
 * form also runs inside an iframe on the studio's own site (/embed/inquire);
 * that page is on the tenant host too, so CORS is unchanged. An optional
 * ?campaign= tag is stored on new leads (leads.campaign).
 *
 * Abuse posture (no auth by design — it's an inquiry form):
 *   - CORS allowlist: tenant portals under APP_ROOT_DOMAIN + localhost dev.
 *   - Honeypot field `website`: bots that fill it get a 200 and no row.
 *   - Time trap `elapsedMs`: sent faster than a person can type gets a 200
 *     and no row.
 *   - Spam check (lead-spam.ts): a name or message no person writes (digits
 *     glued to letters, keyboard mashing, an address imitating OpalSwift, SEO
 *     sales pitches) is refused with 422 looks_like_spam, so a real person
 *     who trips it sees a message and can fix it.
 *   - Studio's own email (studio-own-email.ts): an enquiry sent with the
 *     studio's business email, a staff login or a staff record's email is
 *     someone at the studio trying the form, not a lead. Refused with 422
 *     own_studio_email and a polite message; no row.
 *   - Turnstile: when TURNSTILE_SECRET_KEY is set, a valid captchaToken is
 *     required (403 captcha_failed otherwise). Same widget as the login forms.
 *   - Rate limit: the shared fail-closed limiter (5/hour) keyed on the
 *     submitter's email, else their phone, else the caller IP.
 *   - Writes go only to `leads`, via the shared lead-ingest-core.
 */

const payloadSchema = z.object({
  tenantSubdomain: z.string().min(1).max(63),
  name: z.string().min(1).max(200),
  /** A phone number or an email is required (leadContactProblem, with a clear refusal code). */
  email: z.string().max(320).nullable().optional(),
  phone: z.string().max(30).nullable().optional(),
  message: z.string().max(5000).nullable().optional(),
  interest: z.string().max(200).nullable().optional(),
  src: z.string().max(40).nullable().optional(),
  /** Free-text campaign tag (?campaign= / ?utm_campaign=), normalised server-side. */
  campaign: z.string().max(500).nullable().optional(),
  /** Cloudflare Turnstile token; required only when TURNSTILE_SECRET_KEY is set. */
  captchaToken: z.string().max(4096).nullable().optional(),
  /** The page's check couldn't load on this network (filters): see leadCaptchaGate. */
  checkUnavailable: z.boolean().nullable().optional(),
  /** Answers to the studio's extra questions, keyed by question key (validated below). */
  answers: z.record(z.string(), z.unknown()).nullable().optional(),
  /** Named form (/f/<slug>); absent for the general /inquire form. */
  formSlug: z.string().max(40).nullable().optional(),
  /** Token from an admin's "Send form" link (#invite=…): links the lead to that invite. */
  invite: z.string().max(128).nullable().optional(),
  /**
   * Photographer Book page: a shoot request (package + day). Nothing is
   * charged; it lands as a lead with offering_id + event_date, and the
   * studio confirms it from the leads list (Convert to shoot, prefilled).
   */
  shootRequest: z
    .object({
      offeringId: z.string().guid(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    })
    .nullable()
    .optional(),
  /**
   * "Enquire" on a package that can't be booked online (or price on request):
   * the lead gets that package (offering_id + interest). Not the studio's own
   * active package = ignored, never the enquiry.
   */
  packageId: z.string().guid().nullable().optional(),
  /** The language the visitor used the form in (for the thank-you email). */
  lang: z.enum(["en", "he"]).nullable().optional(),
  /** Honeypot — humans never see it, bots fill it. */
  website: z.string().max(200).nullable().optional(),
  /** Time trap: milliseconds the form was open before sending (absent = not checked). */
  elapsedMs: z.number().nullable().optional(),
  /**
   * Marketing opt-in per channel, with the exact wording shown next to each
   * box (Communications Law §30A proof of consent). Absent = no opt-in.
   */
  marketingConsent: z
    .object({
      version: z.string().max(64),
      items: z
        .array(
          z.object({
            kind: z.enum(["marketing_email", "marketing_sms", "marketing_whatsapp"]),
            wording: z.string().min(1).max(2000),
          }),
        )
        .max(3),
    })
    .nullable()
    .optional(),
});

/**
 * A studio's own address (tenants.custom_domain, e.g. app.creativeballetacademy.com) is ours too:
 * the public form is served there, so it must be allowed to send (2 Dec 2026: every enquiry from
 * the custom domain was refused at the browser). Exact https host match only.
 */
async function isStudioCustomDomain(origin: string | null): Promise<boolean> {
  if (!origin) return false;
  let url: URL;
  try {
    url = new URL(origin.trim());
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "") return false;
  const host = normaliseCustomDomain(url.hostname);
  if (!host) return false;
  const { data } = await createServiceClient()
    .from("tenants")
    .select("id")
    .eq("custom_domain", host)
    .limit(1)
    .maybeSingle();
  return !!data;
}

async function corsHeadersFor(req: Request): Promise<Record<string, string>> {
  const origin = req.headers.get("Origin");
  const allowed =
    isAllowedCrmOrigin(origin, {
      rootDomain: Deno.env.get("APP_ROOT_DOMAIN")?.trim() || null,
      configuredOrigin: Deno.env.get("CRM_CONTACTS_ALLOWED_ORIGIN")?.trim() || null,
    }) || (await isStudioCustomDomain(origin).catch(() => false));
  if (!origin || !allowed) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

function nonEmpty(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Record opt-ins as consent_records and set the lead's quick flag. Never fails the inquiry. */
async function recordLeadMarketingConsent(
  service: ReturnType<typeof createServiceClient>,
  input: {
    tenantId: string;
    leadId: string;
    version: string;
    items: Array<{ kind: string; wording: string }>;
    ip: string | null;
    userAgent: string | null;
  },
): Promise<void> {
  try {
    const rows = input.items.map((item) => ({
      tenant_id: input.tenantId,
      lead_id: input.leadId,
      kind: item.kind,
      granted: true,
      wording: item.wording,
      wording_version: input.version,
      source: "inquiry",
      ip_address: input.ip,
      user_agent: input.userAgent?.slice(0, 512) ?? null,
    }));
    const { error } = await service.from("consent_records").insert(rows);
    if (error) throw error;
    await service.from("leads").update({ marketing_consent: true }).eq("id", input.leadId);
  } catch (err) {
    console.error("crm-lead-capture: could not record marketing consent", err);
  }
}

Deno.serve(withMonitoring("crm-lead-capture", async (req) => {
  const cors = await corsHeadersFor(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, "Content-Type": "application/json" },
    });

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  let payload: z.infer<typeof payloadSchema>;
  try {
    payload = payloadSchema.parse(await req.json());
  } catch {
    return json({ error: "Invalid payload" }, 400);
  }

  // Honeypot and time trap: pretend success, write nothing.
  if (nonEmpty(payload.website) || filledTooFast(payload.elapsedMs)) {
    return json({ outcome: "created" });
  }

  // A phone number or an email, so the studio can always reply. A booking request is confirmed
  // by email. (An email needed for another reason is checked once the studio's form is known.)
  const contactProblem = leadContactProblem(payload, !!payload.shootRequest);
  if (contactProblem) {
    return json({ error: contactProblem }, 400);
  }

  const spamCheck = assessLeadSpam({ name: payload.name, email: payload.email, message: payload.message });
  if (spamCheck.spam) {
    console.warn(`crm-lead-capture: refused as spam (${spamCheck.reasons.join(", ")})`);
    return json({ error: "looks_like_spam" }, 422);
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";

  const captcha = await leadCaptchaGate({
    secret: Deno.env.get("TURNSTILE_SECRET_KEY"),
    token: payload.captchaToken,
    checkUnavailable: payload.checkUnavailable,
    verify: (secret, token) => verifyTurnstile(secret, token, ip === "unknown" ? null : ip),
  });
  if (captcha === "failed") {
    return json({ error: "captcha_failed" }, 403);
  }

  try {
    const service = createServiceClient();

    const { data: tenant, error: tenantError } = await service
      .from("tenants")
      .select(`${LEAD_TENANT_COLUMNS}, business_preset, payment_flow, teaches_classes, lead_form, lead_thank_you, class_reminders`)
      .eq("subdomain", payload.tenantSubdomain.toLowerCase())
      .single();
    if (tenantError || !tenant) {
      return json({ error: "Unknown tenant" }, 404);
    }
    const leadTenant = tenant as unknown as LeadTenant & {
      skin: string | null;
      business_preset: string | null;
      payment_flow: string | null;
      teaches_classes: boolean | null;
      lead_form: unknown;
      lead_thank_you: unknown;
      class_reminders: unknown;
    };

    if (await enquiryUsesStudioEmail(service, leadTenant.id, payload.email)) {
      console.warn("crm-lead-capture: refused, sent with the studio's own email");
      return json({ error: "own_studio_email" }, 422);
    }

    // Named form: narrows the questions and may pre-select a class or
    // package. An enquiry is never dropped because of its form: if the form
    // was switched off, passed its last day or was deleted while the visitor
    // had the page open, the lead is saved without the form (no form_id, no
    // pre-selected class), checked against the questions they were shown.
    let namedForm: { id: string; question_keys: string[] | null; offering_id: string | null } | null = null;
    let closedFormKeys: string[] | null = null;
    let unknownForm = false;
    if (payload.formSlug) {
      const { data: form } = await service
        .from("lead_forms")
        .select("id, active, ends_on, question_keys, offering_id")
        .eq("tenant_id", leadTenant.id)
        .eq("slug", payload.formSlug.trim().toLowerCase())
        .maybeSingle();
      if (!form) {
        unknownForm = true;
      } else if (!leadFormIsOpen(form as { active: boolean; ends_on: string | null }, studioDate())) {
        closedFormKeys = (form as { question_keys: string[] | null }).question_keys;
      } else {
        namedForm = form as { id: string; question_keys: string[] | null; offering_id: string | null };
      }
    }

    // The studio's extra questions. Unknown keys are ignored; a required
    // question left empty or an invalid answer refuses the enquiry (400), so
    // the form can show which field to fix.
    const formConfig = parseLeadFormConfig(leadTenant.lead_form);
    const kind = leadFormKindFor({
      teachesClasses: leadTenant.teaches_classes,
      paymentFlow: leadTenant.payment_flow,
      preset: leadTenant.business_preset,
    });
    const needsClasses = formConfig.presets.class_interest?.enabled === true && kind === "classes";
    let classes: Array<{ id: string; name: string; day_of_week: number | null; start_time: string | null }> = [];
    if (needsClasses) {
      const { data: rows } = await service
        .from("offerings")
        .select("id, name, day_of_week, start_time")
        .eq("tenant_id", leadTenant.id)
        .eq("offering_type", "class")
        .eq("is_public", true)
        .eq("status", "active");
      classes = (rows ?? []) as typeof classes;
    }
    const allQuestions = formQuestions(formConfig, kind, classes);
    const questions = unknownForm
      // We can't know what a deleted form showed: keep valid answers, require none.
      ? allQuestions.map((q) => ({ ...q, required: false }))
      : questionsForForm(allQuestions, namedForm ? namedForm.question_keys : closedFormKeys);
    const checked = validateLeadAnswers(questions, payload.answers ?? {});
    // Phone or message the studio made required (Lead forms > Edit form). Not for a
    // deleted form: we can't know what it showed.
    const missing = unknownForm ? [] : missingBuiltins(formConfig, { phone: payload.phone, message: payload.message });
    if (!checked.ok || missing.length > 0) {
      return json({ error: "invalid_answers", fields: [...missing, ...checked.invalid] }, 400);
    }

    // A free trial is booked and confirmed by email, and a form with no phone box asks only for one.
    const emailNeeded = asksForTrial(questions, payload.answers) ||
      (!unknownForm && builtinSetting(formConfig, "email").required);
    const emailProblem = leadContactProblem(payload, emailNeeded);
    if (emailProblem) {
      return json({ error: emailProblem }, 400);
    }

    const email = nonEmpty(payload.email)?.toLowerCase() ?? null;
    // The last 9 digits, as leads are matched (lead_phone_key): 050…, 972… and +972… count together.
    const phoneDigits = (payload.phone ?? "").replace(/\D/g, "");
    const contactPoint = normaliseContactPoint(email ?? (phoneDigits ? `tel:${phoneDigits.slice(-9)}` : `ip:${ip}`));
    const limit = await checkAndIncrementAttempt(service, leadTenant.id, contactPoint, "email");
    if (!limit.allowed) {
      return json({ error: "Too many requests. Please try again later." }, 429);
    }
    // Sent without the check (it couldn't load): also limited per network address.
    if (captcha === "no_check") {
      const byIp = await checkAndIncrementAttempt(service, leadTenant.id, noCheckLimitKey(ip), "email");
      if (!byIp.allowed) return json({ error: "Too many requests. Please try again later." }, 429);
    }

    // Shoot request from the Book page: a day in the past is refused (the
    // calendar never offers one); a package that is not the studio's own is
    // dropped, never the request.
    let shoot: { offeringId: string | null; packageName: string | null; date: string } | null = null;
    if (payload.shootRequest) {
      if (payload.shootRequest.date < studioDate()) {
        return json({ error: "date_in_past" }, 400);
      }
      const { data: pkg } = await service
        .from("offerings")
        .select("id, name")
        .eq("tenant_id", leadTenant.id)
        .eq("id", payload.shootRequest.offeringId)
        .eq("status", "active")
        .maybeSingle();
      shoot = {
        offeringId: (pkg?.id as string | undefined) ?? null,
        packageName: (pkg?.name as string | undefined) ?? null,
        date: payload.shootRequest.date,
      };
    }

    let enquiryPackage: { id: string; name: string } | null = null;
    if (payload.packageId && !shoot) {
      const { data: pkg } = await service
        .from("offerings")
        .select("id, name")
        .eq("tenant_id", leadTenant.id)
        .eq("id", payload.packageId)
        .eq("status", "active")
        .maybeSingle();
      if (pkg) enquiryPackage = { id: pkg.id as string, name: pkg.name as string };
    }

    const fields = {
      name: payload.name.trim(),
      email,
      phone: nonEmpty(payload.phone),
      interest: nonEmpty(payload.interest) ?? shoot?.packageName ?? enquiryPackage?.name ?? null,
      lastCommunicationNote: nonEmpty(payload.message),
    };

    // The class picked on the studio's own "Which class?" question (a custom
    // question, mapped to classes in the free trial settings, class_reminders.trial):
    // the lead is linked to that class, like the built-in class question does.
    const trialConfig = parseTrialConfig(leadTenant.class_reminders);
    const pickedClass = trialConfig ? trialOfferingId(trialConfig, checked.answers) : null;

    const formColumns = {
      ...(namedForm?.offering_id && !checked.columns.offering_id ? { offering_id: namedForm.offering_id } : {}),
      ...(pickedClass && !checked.columns.offering_id ? { offering_id: pickedClass } : {}),
      ...checked.columns,
      ...(enquiryPackage && !checked.columns.offering_id && !namedForm?.offering_id ? { offering_id: enquiryPackage.id } : {}),
      ...(shoot ? { event_date: shoot.date, ...(shoot.offeringId ? { offering_id: shoot.offeringId } : {}) } : {}),
    };

    const result = await writeInboundLead(service, leadTenant, fields, {
      channel: channelFromSrc(payload.src),
      sourceRef: null,
      receivedAt: new Date().toISOString(),
      campaign: normaliseCampaign(payload.campaign),
      // The form's own class/package applies unless the visitor picked one;
      // a shoot request's package and day win over both.
      form: questions.length > 0 || Object.keys(formColumns).length > 0
        ? { columns: formColumns, answers: checked.answers }
        : null,
      formId: namedForm?.id ?? null,
      language: payload.lang ?? null,
    });

    // News by email needs an email they left themselves.
    const optIns = (payload.marketingConsent?.items ?? []).filter((item) => email !== null || item.kind !== "marketing_email");
    if (optIns.length > 0 && result.leadId) {
      await recordLeadMarketingConsent(service, {
        tenantId: leadTenant.id,
        leadId: result.leadId,
        version: payload.marketingConsent!.version,
        items: optIns,
        ip: ip === "unknown" ? null : ip,
        userAgent: req.headers.get("user-agent"),
      });
    }

    // Came from an admin's "Send form" link: mark the invite answered and link the lead.
    const inviteToken = cleanInviteToken(payload.invite);
    if (inviteToken && result.leadId) {
      const { error: inviteError } = await service
        .from("lead_form_invites")
        .update({ used_at: new Date().toISOString(), lead_id: result.leadId })
        .eq("tenant_id", leadTenant.id)
        .eq("token_hash", await inviteTokenHash(inviteToken))
        .gt("expires_at", new Date().toISOString())
        .is("used_at", null);
      if (inviteError) console.error("crm-lead-capture: invite not updated", inviteError.message);
    }

    // The studio hears about a new lead, and about a repeat sign-up only when
    // it brings something new; the same form sent twice does not alert again.
    // A shoot request always does.
    if (result.outcome !== "duplicate" && (shouldAlertStudio(result) || shoot)) {
      await notifyTenantOfLead(
        service,
        leadTenant,
        fields,
        result.outcome,
        shoot && result.leadId ? { leadId: result.leadId, packageName: shoot.packageName, date: shoot.date } : null,
      );
    }

    // A new sign-up gets the studio's own thank-you email, when it is on.
    // A repeat sign-up (same email) does not get it again.
    if (result.outcome === "created" && fields.email && !shoot) {
      await sendLeadThankYou(service, leadTenant, fields.email, fields.name, payload.lang ?? null);
    }

    // "Yes" to a trial question: they sign the studio's form next, which books
    // the free trial (lead-trial.ts). Never in the way of the enquiry.
    let trial: LeadTrialResult | null = null;
    if (result.leadId && fields.email && !shoot && asksForTrial(questions, payload.answers)) {
      trial = await startLeadTrial(service, {
        tenant: leadTenant,
        leadId: result.leadId,
        email: fields.email,
        name: fields.name,
        lang: payload.lang ?? null,
      });
    }

    return json(
      { outcome: result.outcome, ...(trial ? { trial } : {}) },
      result.outcome === "created" ? 201 : 200,
    );
  } catch (err) {
    console.error("crm-lead-capture: unhandled error", err);
    return json({ error: "Internal error" }, 500);
  }
}));

/** Never fails the capture: the lead is already saved. */
async function sendLeadThankYou(
  service: ReturnType<typeof createServiceClient>,
  tenant: LeadTenant & { lead_thank_you: unknown },
  email: string,
  name: string,
  lang: Language | null,
): Promise<void> {
  try {
    const email_ = buildLeadThankYou(
      parseLeadThankYou(tenant.lead_thank_you),
      lang ?? languageOf(tenant.language_default),
      { name, studio: tenant.name },
    );
    if (!email_) return;
    const config = await getTenantEmailConfig(service, tenant.id);
    const sender = resolveTenantSender(tenant);
    const sent = await sendRenderedEmail({
      to: email,
      from: sender.from,
      replyTo: sender.replyTo,
      subject: email_.subject,
      renderInput: {
        templateName: EMAIL_TEMPLATE_NAMES.ADMIN_ANNOUNCEMENT,
        language: email_.language,
        schoolName: tenant.name,
        tenantColors: { primary_color: config.primary_color, accent_color: config.accent_color },
        variables: { subject: email_.subject, body: email_.body },
      },
    });
    await service.from("notification_log").insert({
      tenant_id: tenant.id,
      recipient_email: email,
      channel: "email",
      template_name: "crm_lead_thank_you",
      subject: email_.subject,
      body_preview: email_.body.slice(0, 200),
      external_msg_id: sent.id,
      status: "sent",
      sent_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error("crm-lead-capture: thank-you email failed (lead saved)", err);
  }
}
