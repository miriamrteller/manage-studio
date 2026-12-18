import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { signWaiverToken } from "./waiver-token.ts";
import { EMAIL_TEMPLATE_NAMES, sendRenderedEmail } from "./email-send.ts";
import { getTenantEmailConfig } from "./tenant-email.ts";
import { resolveTenantSender } from "./notification-from.ts";
import { tenantBaseUrl, TENANT_URL_COLUMNS } from "./tenant-url.ts";
import type { LeadTenant } from "./crm-contract/lead-ingest-core.ts";
import { bilingualEmail } from "./bilingual-email.ts";
import { languageOf, type Language } from "./email-dist/i18n/languages.js";

/**
 * Free trial class from the enquiry form (owner, 28 Nov 2026).
 *
 * Someone answers "Yes" to a trial question. They sign the studio's form
 * (waiver) straight after sending, on the same page; signing books the trial
 * (leads.trial_waiver_evidence_id). Nothing to pay. The same link is emailed,
 * so a person who closes the page can still sign later.
 *
 * A studio with no active form: the trial is booked at once (nothing to sign).
 */

/** How long the signing link works. */
export const TRIAL_LINK_DAYS = 30;

/** Stages a booked trial moves a lead from; a lead further along keeps its stage. */
export const EARLY_LEAD_STAGES = ["new", "contacted", "qualified"] as const;

export interface LeadTrialResult {
  /** WaiverToken for the signing step; null when nothing needs signing. */
  token: string | null;
  /** True when the trial is already booked (signed before, or no form to sign). */
  booked: boolean;
}

export function trialSignPath(token: string): string {
  return `/trial?t=${encodeURIComponent(token)}`;
}

/** Marks the trial booked on the lead and moves an early lead to "Trial booked". */
export async function markTrialBooked(
  service: SupabaseClient,
  params: { tenantId: string; leadId: string; evidenceId: string | null },
): Promise<void> {
  const { tenantId, leadId, evidenceId } = params;
  if (evidenceId) {
    await service
      .from("leads")
      .update({ trial_waiver_evidence_id: evidenceId })
      .eq("id", leadId)
      .eq("tenant_id", tenantId);
  }
  await service
    .from("leads")
    .update({ stage: "trial_booked" })
    .eq("id", leadId)
    .eq("tenant_id", tenantId)
    .in("stage", [...EARLY_LEAD_STAGES]);
}

/**
 * Called by crm-lead-capture once the lead is saved. Never throws: the lead is
 * already saved, so a problem here only means no signing step on the page.
 */
export async function startLeadTrial(
  service: SupabaseClient,
  params: {
    tenant: LeadTenant;
    leadId: string;
    email: string;
    name: string;
    lang: Language | null;
  },
): Promise<LeadTrialResult | null> {
  const { tenant, leadId, email, name, lang } = params;
  try {
    await service
      .from("leads")
      .update({ trial_requested_at: new Date().toISOString() })
      .eq("id", leadId)
      .eq("tenant_id", tenant.id)
      .is("trial_requested_at", null);

    const { data: lead } = await service
      .from("leads")
      .select("trial_waiver_evidence_id")
      .eq("id", leadId)
      .eq("tenant_id", tenant.id)
      .maybeSingle();
    if (lead?.trial_waiver_evidence_id) return { token: null, booked: true };

    const { count } = await service
      .from("consent_templates")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant.id)
      .eq("status", "active");
    if (!count) {
      await markTrialBooked(service, { tenantId: tenant.id, leadId, evidenceId: null });
      return { token: null, booked: true };
    }

    const token = await signWaiverToken(service, {
      eid: "",
      lid: leadId,
      tid: tenant.id,
      em: email.trim().toLowerCase(),
      exp: Math.floor(Date.now() / 1000) + TRIAL_LINK_DAYS * 24 * 3600,
    });
    await sendTrialSignEmail(service, { tenant, email, name, lang, token });
    return { token, booked: false };
  } catch (err) {
    console.error("lead-trial: could not start the trial signing (lead saved)", err instanceof Error ? err.message : err);
    return null;
  }
}

export function trialSignEmailText(
  language: Language,
  vars: { name: string; studio: string; link: string },
): { subject: string; body: string } {
  const he = {
    subject: `שיעור הניסיון החינמי שלכם ב${vars.studio}`,
    body:
      `שלום ${vars.name},\n\n` +
      `תודה שביקשתם שיעור ניסיון חינמי. כדי לשריין אותו, חתמו על הטופס של ${vars.studio} כאן:\n` +
      `${vars.link}\n\n` +
      `אם כבר חתמתם, אין צורך לעשות שום דבר נוסף.`,
  };
  const en = {
    subject: `Your free trial class at ${vars.studio}`,
    body:
      `Hello ${vars.name},\n\n` +
      `Thank you for asking for a free trial class. To book it, sign ${vars.studio}'s form here:\n` +
      `${vars.link}\n\n` +
      `If you have already signed it, there is nothing more to do.`,
  };
  // Owner, 2 Dec 2026: every email is English first, then Hebrew (language kept for callers).
  void language;
  return bilingualEmail(en, he);
}

async function sendTrialSignEmail(
  service: SupabaseClient,
  params: { tenant: LeadTenant; email: string; name: string; lang: Language | null; token: string },
): Promise<void> {
  const { tenant, email, name, token } = params;
  try {
    const language = params.lang ?? languageOf(tenant.language_default);
    const { data: urlRow } = await service
      .from("tenants")
      .select(TENANT_URL_COLUMNS)
      .eq("id", tenant.id)
      .maybeSingle();
    const link = `${tenantBaseUrl(urlRow ?? tenant.subdomain)}${trialSignPath(token)}`;
    const text = trialSignEmailText(language, { name, studio: tenant.name, link });
    const config = await getTenantEmailConfig(service, tenant.id);
    const sender = resolveTenantSender(tenant);
    const sent = await sendRenderedEmail({
      to: email,
      from: sender.from,
      replyTo: sender.replyTo,
      subject: text.subject,
      renderInput: {
        templateName: EMAIL_TEMPLATE_NAMES.ADMIN_ANNOUNCEMENT,
        // English first (left to right); the Hebrew half follows.
        language: "en",
        schoolName: tenant.name,
        tenantColors: { primary_color: config.primary_color, accent_color: config.accent_color },
        variables: { subject: text.subject, body: text.body },
      },
    });
    await service.from("notification_log").insert({
      tenant_id: tenant.id,
      recipient_email: email,
      channel: "email",
      template_name: "crm_lead_trial_sign",
      subject: text.subject,
      // The link is a signing credential: never stored in the log.
      body_preview: text.body.replace(link, "[link]").slice(0, 200),
      external_msg_id: sent.id,
      status: "sent",
      sent_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error("lead-trial: signing email failed (page still shows the form)", err instanceof Error ? err.message : err);
  }
}
