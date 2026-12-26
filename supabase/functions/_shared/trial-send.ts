/**
 * Sends the free trial class emails (see trial-reminders.ts for the rules):
 *  - runTrialMorning: run-class-reminders, on each trial date;
 *  - sendTrialBookedConfirmation: accept-waiver, right after the trial form is signed.
 * Never throws to the caller for one email: a failure is logged in notification_log.
 * The studio's inbox (contact_email) gets a copy of each email, or a NOT SENT alert.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { EMAIL_TEMPLATE_NAMES, sendRenderedEmail } from "./email-send.ts";
import { resolveTenantSender, TENANT_SENDER_COLUMNS, type TenantSenderInput } from "./notification-from.ts";
import { tenantBaseUrl, TENANT_URL_COLUMNS } from "./tenant-url.ts";
import { signWaiverToken } from "./waiver-token.ts";
import { TRIAL_LINK_DAYS, trialSignPath } from "./lead-trial.ts";
import { parseEmailTexts } from "./email-dist/emailTexts.js";
import { parseClassReminders, whereFor } from "./class-reminders.ts";
import type { EmailText } from "./bilingual-email.ts";
import { loadTrialData, TRIAL_LEAD_COLUMNS, waitlistOffers, type TrialLead as BookingLead } from "./trial-booking.ts";
import {
  classOptionLabel,
  nextTrialDate,
  parseTrialConfig,
  pickedClassLabel,
  trialOfferingId,
  saidYesToTrial,
  trialAnswerKey,
  trialDayKey,
  trialEmail,
  type TrialConfig,
} from "./trial-reminders.ts";
import { studioDate } from "./email-dist/studioTime.js";
import { copyIn } from "./email-dist/i18n/copy.js";
import { languageOf, type Language } from "./email-dist/i18n/languages.js";
import { trialLeadIds } from "./platform-hq-leads.ts";

export const TRIAL_MORNING = "trial_reminder_morning";
export const TRIAL_BOOKED = "trial_booked_confirmation";

export const TRIAL_TENANT_COLUMNS =
  `id, name, language_default, primary_color, accent_color, lead_form, class_reminders, email_texts, ${TENANT_URL_COLUMNS}, ${TENANT_SENDER_COLUMNS}`;

export interface TrialTenant extends Record<string, unknown> {
  id: string;
  name: string;
  primary_color: string | null;
  accent_color: string | null;
  lead_form: unknown;
  class_reminders: unknown;
}

interface TrialLead {
  id: string;
  name: string | null;
  email: string | null;
  child_name: string | null;
  answers: unknown;
  stage: string | null;
  created_at: string;
  trial_requested_at: string | null;
  trial_person_id: string | null;
  trial_waiver_evidence_id: string | null;
  offering_id: string | null;
}

interface TrialOffering {
  id: string;
  name: string;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
}

const LEAD_COLUMNS =
  "id, name, email, child_name, answers, stage, created_at, trial_requested_at, trial_person_id, trial_waiver_evidence_id, " +
  "offering_id";

interface TrialRow {
  id: string;
  lead_id: string;
  offering_id: string;
  trial_date: string | null;
}

type Counts = { sent: number; skipped: number; failed: number };

async function loadOfferings(service: SupabaseClient, tenantId: string, ids: string[]): Promise<Map<string, TrialOffering>> {
  const wanted = [...new Set(ids.filter(Boolean))];
  if (wanted.length === 0) return new Map();
  const { data } = await service
    .from("offerings")
    .select("id, name, start_time, end_time, location")
    .eq("tenant_id", tenantId)
    .in("id", wanted);
  return new Map(((data ?? []) as TrialOffering[]).map((o) => [o.id, o]));
}

async function childName(service: SupabaseClient, tenantId: string, lead: TrialLead): Promise<string | null> {
  if (lead.trial_person_id) {
    const { data } = await service
      .from("people")
      .select("name, email")
      .eq("id", lead.trial_person_id)
      .eq("tenant_id", tenantId)
      .maybeSingle();
    // The trial is for the sender herself (e.g. the women's class): no child name.
    if (data && !(data as { email: string | null }).email) return (data as { name: string | null }).name;
    if (data) return null;
  }
  return lead.child_name;
}

async function signLinkFor(service: SupabaseClient, tenant: TrialTenant, lead: TrialLead, email: string): Promise<string> {
  const token = await signWaiverToken(service, {
    eid: "",
    lid: lead.id,
    tid: tenant.id,
    em: email,
    exp: Math.floor(Date.now() / 1000) + TRIAL_LINK_DAYS * 24 * 3600,
  });
  if (!lead.trial_requested_at) {
    // They said Yes on the form before the trial needed signing: record the request.
    await service.from("leads").update({ trial_requested_at: new Date().toISOString() })
      .eq("id", lead.id).eq("tenant_id", tenant.id).is("trial_requested_at", null);
  }
  return `${tenantBaseUrl(tenant as never)}${trialSignPath(token)}`;
}

/** Claims the email (unique dunning_key), sends it, and records the outcome. */
async function claimAndSend(
  service: SupabaseClient,
  tenant: TrialTenant,
  params: { email: string; templateName: string; key: string; date: string; leadId: string; text: EmailText; link: string | null },
): Promise<"sent" | "skipped" | "failed"> {
  const { email, templateName, key, date, leadId, text, link } = params;
  // The once-key is shared across the trial emails (the unique index is per template):
  // a lead who already got the booking confirmation today gets no morning email.
  const { data: already } = await service
    .from("notification_log")
    .select("id")
    .eq("tenant_id", tenant.id)
    .filter("variables->>dunning_key", "eq", key)
    .in("status", ["pending", "sent", "delivered", "read"])
    .limit(1);
  if ((already ?? []).length > 0) return "skipped";
  const { data: claim, error: claimError } = await service
    .from("notification_log")
    .insert({
      tenant_id: tenant.id,
      recipient_email: email,
      channel: "email",
      template_name: templateName,
      subject: text.subject,
      // A signing link is a credential: never stored in the log.
      body_preview: (link ? text.body.split(link).join("[link]") : text.body).slice(0, 200),
      status: "pending",
      variables: { dunning_key: key, class_date: date, lead_id: leadId },
    })
    .select("id")
    .single();
  if (claimError || !claim) return "skipped";
  const claimId = (claim as { id: string }).id;
  try {
    const sender = resolveTenantSender(tenant as unknown as TenantSenderInput);
    const sent = await sendRenderedEmail({
      to: email,
      from: sender.from,
      replyTo: sender.replyTo,
      subject: text.subject,
      renderInput: {
        templateName: EMAIL_TEMPLATE_NAMES.ADMIN_ANNOUNCEMENT,
        language: "en",
        schoolName: tenant.name,
        tenantColors: {
          primary_color: tenant.primary_color ?? undefined,
          accent_color: tenant.accent_color ?? undefined,
        },
        variables: { subject: text.subject, body: text.body },
      },
    });
    await service.from("notification_log")
      .update({ status: "sent", sent_at: new Date().toISOString(), external_msg_id: sent.id ?? null })
      .eq("id", claimId);
    await sendStudioCopy(tenant, { email, text, link, failure: null });
    return "sent";
  } catch (err) {
    console.error(`[trial-send] ${tenant.id} ${templateName}:`, err);
    await service.from("notification_log")
      .update({ status: "failed", failure_reason: String(err).slice(0, 500) })
      .eq("id", claimId);
    await sendStudioCopy(tenant, { email, text, link, failure: String(err).slice(0, 300) });
    return "failed";
  }
}

/**
 * The studio's copy text, in the studio's language: who it went to (or why it did not go),
 * then the email as sent.
 */
export function studioCopyText(
  params: { email: string; text: EmailText; link: string | null; failure: string | null; language?: Language },
): EmailText {
  const { email, text, link, failure } = params;
  const t = copyIn(params.language ?? "en");
  const body = link ? text.body.split(link).join(t("studio_copy.link_hidden")) : text.body;
  if (failure) {
    return {
      subject: t("studio_copy.failed_subject", { subject: text.subject }),
      body: `${t("studio_copy.failed_body", { email, reason: failure })}\n\n---\n\n${body}`,
    };
  }
  return {
    subject: t("studio_copy.sent_subject", { subject: text.subject }),
    body: `${t("studio_copy.sent_body", { email })}\n\n---\n\n${body}`,
  };
}

/**
 * Owner, 2 Dec 2026 ("how do I know I can rely on these emails going out?"):
 * the studio's inbox gets a copy of every trial email, or a NOT SENT alert.
 * Never throws.
 */
async function sendStudioCopy(
  tenant: TrialTenant,
  params: { email: string; text: EmailText; link: string | null; failure: string | null },
): Promise<void> {
  try {
    const sender = resolveTenantSender(tenant as unknown as TenantSenderInput);
    const language = languageOf(tenant.language_default, "he");
    const copy = studioCopyText({ ...params, language });
    await sendRenderedEmail({
      to: sender.replyTo,
      from: sender.from,
      replyTo: params.email,
      subject: copy.subject,
      renderInput: {
        templateName: EMAIL_TEMPLATE_NAMES.ADMIN_ANNOUNCEMENT,
        language,
        schoolName: tenant.name,
        tenantColors: {
          primary_color: tenant.primary_color ?? undefined,
          accent_color: tenant.accent_color ?? undefined,
        },
        variables: { subject: copy.subject, body: copy.body },
      },
    });
  } catch (err) {
    console.error(`[trial-send] ${tenant.id} studio copy failed:`, err);
  }
}

async function buildFor(
  service: SupabaseClient,
  tenant: TrialTenant,
  lead: TrialLead,
  offering: TrialOffering,
  date: string,
  today: string,
  kind: "morning" | "booked",
  previewLink: string | null = null,
  /** The trial link email only: the studio's own words (owner, 17 Dec 2026). */
  ownWords = false,
): Promise<{ text: EmailText; link: string | null } | null> {
  const email = lead.email?.trim().toLowerCase();
  if (!email || !offering.start_time) return null;
  const reminders = parseClassReminders(tenant.class_reminders);
  const link = lead.trial_waiver_evidence_id
    ? null
    : previewLink ?? await signLinkFor(service, tenant, lead, email);
  // The class as the form names it: age group and time, in each language.
  const config = parseTrialConfig(tenant.class_reminders);
  const picked = config
    ? classOptionLabel(tenant.lead_form, config, offering.id) ??
      (trialOfferingId(config, lead.answers) === offering.id ? pickedClassLabel(config, lead.answers) : null)
    : null;
  const text = trialEmail({
    parentName: lead.name,
    childName: await childName(service, tenant.id, lead),
    className: picked?.en ?? offering.name,
    classNameHe: picked?.he ?? null,
    date,
    startTime: offering.start_time,
    endTime: offering.end_time,
    location: whereFor(reminders, "en", offering.location),
    locationHe: whereFor(reminders, "he", offering.location),
    wearEn: reminders.wear_en,
    wearHe: reminders.wear_he,
    studio: tenant.name,
    signLink: link,
    isToday: date === today,
    words: ownWords ? parseEmailTexts(tenant.email_texts, "trial_offer") : null,
  }, kind);
  return { text, link };
}

async function loadTenant(service: SupabaseClient, tenantId: string): Promise<TrialTenant | null> {
  const { data } = await service.from("tenants").select(TRIAL_TENANT_COLUMNS).eq("id", tenantId).maybeSingle();
  return (data as TrialTenant | null) ?? null;
}

async function loadLead(service: SupabaseClient, tenantId: string, leadId: string): Promise<TrialLead | null> {
  const { data } = await service.from("leads").select(LEAD_COLUMNS).eq("id", leadId).eq("tenant_id", tenantId).maybeSingle();
  return (data as TrialLead | null) ?? null;
}

/** notification_log key of a studio-sent trial's day email (shared by the morning email and a same-day confirmation). */
function trialRowDayKey(trialId: string, date: string): string {
  return `trial-day:${trialId}:${date}`;
}

/** On a trial day: the morning email for each trial that day. */
export async function runTrialMorning(
  service: SupabaseClient,
  tenant: TrialTenant,
  today: string,
  counts: Counts,
): Promise<void> {
  const config: TrialConfig | null = parseTrialConfig(tenant.class_reminders);
  if (!config) return;

  // Trials the studio sent (lead_trials), each on its own day.
  const { data: trialRows, error: trialError } = await service
    .from("lead_trials")
    .select("id, lead_id, offering_id, trial_date")
    .eq("tenant_id", tenant.id)
    .eq("trial_date", today);
  if (trialError) throw trialError;
  const trials = (trialRows ?? []) as TrialRow[];

  // A one-off trial day (config dates, the 2 Dec 2026 open day): everyone who asked.
  const trialDay = config.dates.includes(today);
  const answerKey = trialAnswerKey(tenant.lead_form);
  let legacy: TrialLead[] = [];
  if (trialDay) {
    const { data: leadRows, error } = await service
      .from("leads")
      .select(LEAD_COLUMNS)
      .eq("tenant_id", tenant.id)
      .not("email", "is", null)
      .neq("stage", "lost");
    if (error) throw error;
    const withRows = new Set(trials.map((t) => t.lead_id));
    // Trial studios in HQ are OpalSwift's leads, never sent a studio's trial day.
    const trialStudios = await trialLeadIds(service, tenant.id);
    legacy = ((leadRows ?? []) as unknown as TrialLead[]).filter((l) =>
      !withRows.has(l.id) && !trialStudios.has(l.id) && studioDate(new Date(l.created_at)) <= today &&
      (l.trial_requested_at !== null || saidYesToTrial(answerKey, l.answers))
    );
  }
  if (trials.length === 0 && legacy.length === 0) return;

  const leadIds = [...new Set(trials.map((t) => t.lead_id))];
  const { data: trialLeadRows } = leadIds.length
    ? await service.from("leads").select(LEAD_COLUMNS).eq("tenant_id", tenant.id).in("id", leadIds)
    : { data: [] };
  const leads = new Map(((trialLeadRows ?? []) as unknown as TrialLead[]).map((l) => [l.id, l]));
  const offerings = await loadOfferings(service, tenant.id, [
    ...config.class_offerings,
    ...trials.map((t) => t.offering_id),
    ...legacy.map((l) => l.offering_id ?? ""),
  ]);

  const jobs: Array<{ lead: TrialLead; offering: TrialOffering | undefined; key: string; justAsked: boolean }> = [];
  for (const t of trials) {
    const lead = leads.get(t.lead_id);
    if (!lead || !lead.email || lead.stage === "lost") {
      counts.skipped += 1;
      continue;
    }
    jobs.push({
      lead,
      offering: offerings.get(t.offering_id),
      key: trialRowDayKey(t.id, today),
      // Sent today and not signed yet: they were just emailed the link with everything in it.
      justAsked: !lead.trial_waiver_evidence_id && lead.trial_requested_at !== null &&
        studioDate(new Date(lead.trial_requested_at)) === today,
    });
  }
  for (const lead of legacy) {
    jobs.push({
      lead,
      offering: offerings.get(trialOfferingId(config, lead.answers) ?? lead.offering_id ?? ""),
      key: trialDayKey(lead.id, today),
      justAsked: !lead.trial_waiver_evidence_id && lead.trial_requested_at !== null &&
        studioDate(new Date(lead.trial_requested_at)) === today,
    });
  }

  for (const job of jobs) {
    if (!job.offering || job.justAsked) {
      counts.skipped += 1;
      continue;
    }
    const built = await buildFor(service, tenant, job.lead, job.offering, today, today, "morning");
    if (!built) {
      counts.skipped += 1;
      continue;
    }
    const outcome = await claimAndSend(service, tenant, {
      email: job.lead.email!.trim().toLowerCase(),
      templateName: TRIAL_MORNING,
      key: job.key,
      date: today,
      leadId: job.lead.id,
      text: built.text,
      link: built.link,
    });
    counts[outcome] += 1;
  }
}

/** Right after the trial form is signed: "your free trial class is booked", for each coming trial. Never throws. */
export async function sendTrialBookedConfirmation(
  service: SupabaseClient,
  params: { tenantId: string; leadId: string },
): Promise<void> {
  try {
    const tenant = await loadTenant(service, params.tenantId);
    const config = tenant ? parseTrialConfig(tenant.class_reminders) : null;
    if (!tenant || !config) return;
    const today = studioDate();
    const lead = await loadLead(service, tenant.id, params.leadId);
    if (!lead || !lead.trial_waiver_evidence_id) return;

    const { data: trialRows } = await service
      .from("lead_trials")
      .select("id, lead_id, offering_id, trial_date")
      .eq("tenant_id", tenant.id)
      .eq("lead_id", lead.id)
      .gte("trial_date", today);
    const trials = (trialRows ?? []) as TrialRow[];
    const jobs: Array<{ offeringId: string | null; date: string; key: string }> = trials.map((t) => ({
      offeringId: t.offering_id,
      date: t.trial_date!,
      // On the trial day it shares the morning email's key: one email, not two.
      key: t.trial_date === today ? trialRowDayKey(t.id, today) : `trial-booked:${t.id}:${t.trial_date}`,
    }));
    if (jobs.length === 0) {
      // The one-off trial day (config dates).
      const date = nextTrialDate(config, today);
      if (!date) return;
      jobs.push({
        offeringId: trialOfferingId(config, lead.answers) ?? lead.offering_id,
        date,
        key: date === today ? trialDayKey(lead.id, date) : `trial-booked:${lead.id}:${date}`,
      });
    }
    const offerings = await loadOfferings(service, tenant.id, jobs.map((j) => j.offeringId ?? ""));
    for (const job of jobs) {
      const offering = offerings.get(job.offeringId ?? "");
      if (!offering) continue;
      const built = await buildFor(service, tenant, lead, offering, job.date, today, "booked");
      if (!built) continue;
      await claimAndSend(service, tenant, {
        email: lead.email!.trim().toLowerCase(),
        templateName: TRIAL_BOOKED,
        key: job.key,
        date: job.date,
        leadId: lead.id,
        text: built.text,
        link: built.link,
      });
    }
  } catch (err) {
    console.error("[trial-send] booking confirmation failed (trial still booked)", err instanceof Error ? err.message : err);
  }
}

export const TRIAL_OFFER = "trial_offer";

/** What the preview shows instead of the parent's own signing link. */
export const PREVIEW_LINK = "https://…/trial-link";

async function loadTrialRow(service: SupabaseClient, tenantId: string, trialId: string): Promise<TrialRow | null> {
  const { data } = await service
    .from("lead_trials")
    .select("id, lead_id, offering_id, trial_date")
    .eq("id", trialId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  return (data as TrialRow | null) ?? null;
}

/**
 * The trial link email (sent by the studio, or automatically from the waiting
 * list): the class, its day, where, what to wear, and the link to sign, which
 * books it (already signed: "your free trial class is booked").
 */
export async function sendTrialOffer(
  service: SupabaseClient,
  params: { tenantId: string; trialId: string },
): Promise<"sent" | "skipped" | "failed"> {
  const tenant = await loadTenant(service, params.tenantId);
  if (!tenant) return "skipped";
  const trial = await loadTrialRow(service, tenant.id, params.trialId);
  if (!trial?.trial_date) return "skipped";
  const lead = await loadLead(service, tenant.id, trial.lead_id);
  if (!lead?.email) return "skipped";
  const offering = (await loadOfferings(service, tenant.id, [trial.offering_id])).get(trial.offering_id);
  if (!offering) return "skipped";
  const today = studioDate();
  const signed = !!lead.trial_waiver_evidence_id;
  const built = await buildFor(service, tenant, lead, offering, trial.trial_date, today, signed ? "booked" : "morning", null, true);
  if (!built) return "skipped";
  return await claimAndSend(service, tenant, {
    email: lead.email.trim().toLowerCase(),
    templateName: TRIAL_OFFER,
    // Each send is its own email (the studio may send it again).
    key: `trial-offer:${trial.id}:${trial.trial_date}:${Date.now()}`,
    date: trial.trial_date,
    leadId: lead.id,
    text: built.text,
    link: built.link,
  });
}

/** The trial link email as it would go to this lead for this class and day, with a stand-in link. */
export async function previewTrialOffer(
  service: SupabaseClient,
  params: { tenantId: string; leadId: string; offeringId: string; date: string },
): Promise<EmailText | null> {
  const tenant = await loadTenant(service, params.tenantId);
  if (!tenant) return null;
  const lead = await loadLead(service, tenant.id, params.leadId);
  const offering = (await loadOfferings(service, tenant.id, [params.offeringId])).get(params.offeringId);
  if (!lead || !offering) return null;
  const today = studioDate();
  const signed = !!lead.trial_waiver_evidence_id;
  const built = await buildFor(service, tenant, lead, offering, params.date, today, signed ? "booked" : "morning", PREVIEW_LINK, true);
  return built?.text ?? null;
}

/**
 * The trial waiting lists (owner, 2 Dec 2026): when a class's next meeting
 * has a place, the first in line is booked into it and emailed the trial link
 * automatically. The studio gets its copy, as with every trial email.
 */
export async function runTrialWaitlist(service: SupabaseClient, tenant: TrialTenant, counts: Counts): Promise<void> {
  const { data: waiting } = await service
    .from("lead_trials")
    .select("id")
    .eq("tenant_id", tenant.id)
    .is("trial_date", null)
    .not("waitlist_at", "is", null)
    .is("offered_at", null)
    .limit(1);
  if ((waiting ?? []).length === 0) return;
  const data = await loadTrialData(service, tenant.id);
  const leadIds = [...new Set(data.trials.filter((t) => !t.trial_date && t.waitlist_at).map((t) => t.lead_id))];
  const { data: leadRows, error } = await service
    .from("leads")
    .select(TRIAL_LEAD_COLUMNS)
    .eq("tenant_id", tenant.id)
    .in("id", leadIds);
  if (error) throw error;
  const leads = new Map(((leadRows ?? []) as unknown as BookingLead[]).map((l) => [l.id, l]));
  for (const offer of waitlistOffers(data, leads)) {
    // Book it only if it is still waiting (another run may have offered it meanwhile).
    const { data: claimed } = await service
      .from("lead_trials")
      .update({ trial_date: offer.date, sent_at: new Date().toISOString(), offered_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", offer.trial.id)
      .is("trial_date", null)
      .is("offered_at", null)
      .select("id");
    if ((claimed ?? []).length === 0) {
      counts.skipped += 1;
      continue;
    }
    await service.from("leads").update({ trial_requested_at: new Date().toISOString() })
      .eq("id", offer.trial.lead_id).eq("tenant_id", tenant.id);
    counts[await sendTrialOffer(service, { tenantId: tenant.id, trialId: offer.trial.id })] += 1;
  }
}
