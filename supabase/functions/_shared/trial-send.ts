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
import { FORM_TIME_ZONE, todayIn } from "./email-dist/leadForm.js";
import { parseClassReminders, whereFor } from "./class-reminders.ts";
import type { EmailText } from "./bilingual-email.ts";
import {
  nextTrialDate,
  parseTrialConfig,
  pickedClassLabel,
  saidYesToTrial,
  trialAnswerKey,
  trialDayKey,
  trialEmail,
  trialOfferingId,
  type TrialConfig,
} from "./trial-reminders.ts";

export const TRIAL_MORNING = "trial_reminder_morning";
export const TRIAL_BOOKED = "trial_booked_confirmation";

export const TRIAL_TENANT_COLUMNS =
  `id, name, primary_color, accent_color, lead_form, class_reminders, ${TENANT_URL_COLUMNS}, ${TENANT_SENDER_COLUMNS}`;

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
}

interface TrialOffering {
  id: string;
  name: string;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
}

const LEAD_COLUMNS =
  "id, name, email, child_name, answers, stage, created_at, trial_requested_at, trial_person_id, trial_waiver_evidence_id";

type Counts = { sent: number; skipped: number; failed: number };

/** Israel date of a timestamp. */
function israelDate(ts: string): string {
  return todayIn(FORM_TIME_ZONE, new Date(ts));
}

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

/** The studio's copy text: who it went to (or why it did not go), then the email as sent. */
export function studioCopyText(
  params: { email: string; text: EmailText; link: string | null; failure: string | null },
): EmailText {
  const { email, text, link, failure } = params;
  const body = link ? text.body.split(link).join("[their own signing link]") : text.body;
  if (failure) {
    return {
      subject: `NOT SENT: ${text.subject}`,
      body: `This automatic email could NOT be sent to ${email}. Please contact them yourself.\nReason: ${failure}\n\n---\n\n${body}`,
    };
  }
  return {
    subject: `Copy: ${text.subject}`,
    body: `Your copy: this automatic email was sent to ${email}.\n\n---\n\n${body}`,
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
    const copy = studioCopyText(params);
    await sendRenderedEmail({
      to: sender.replyTo,
      from: sender.from,
      replyTo: params.email,
      subject: copy.subject,
      renderInput: {
        templateName: EMAIL_TEMPLATE_NAMES.ADMIN_ANNOUNCEMENT,
        language: "en",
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
): Promise<{ text: EmailText; link: string | null } | null> {
  const email = lead.email?.trim().toLowerCase();
  if (!email || !offering.start_time) return null;
  const reminders = parseClassReminders(tenant.class_reminders);
  const link = lead.trial_waiver_evidence_id ? null : await signLinkFor(service, tenant, lead, email);
  // The class as the parent picked it: age group and time, in each language.
  const config = parseTrialConfig(tenant.class_reminders);
  const picked = config ? pickedClassLabel(config, lead.answers) : null;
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
  }, kind);
  return { text, link };
}

/** On a trial date: the morning email to everyone who asked for the trial. */
export async function runTrialMorning(
  service: SupabaseClient,
  tenant: TrialTenant,
  today: string,
  counts: Counts,
): Promise<void> {
  const config: TrialConfig | null = parseTrialConfig(tenant.class_reminders);
  if (!config || !config.dates.includes(today)) return;
  const answerKey = trialAnswerKey(tenant.lead_form);

  const { data: leadRows, error } = await service
    .from("leads")
    .select(LEAD_COLUMNS)
    .eq("tenant_id", tenant.id)
    .not("email", "is", null)
    .neq("stage", "lost");
  if (error) throw error;
  const leads = ((leadRows ?? []) as TrialLead[]).filter((l) =>
    israelDate(l.created_at) <= today && (l.trial_requested_at !== null || saidYesToTrial(answerKey, l.answers))
  );
  const offerings = await loadOfferings(service, tenant.id, config.class_offerings);

  for (const lead of leads) {
    const offering = offerings.get(trialOfferingId(config, lead.answers) ?? "");
    // Asked today and not signed yet: they were just emailed the signing link.
    const justAsked = !lead.trial_waiver_evidence_id && lead.trial_requested_at !== null &&
      israelDate(lead.trial_requested_at) === today;
    if (!offering || justAsked) {
      counts.skipped += 1;
      continue;
    }
    const built = await buildFor(service, tenant, lead, offering, today, today, "morning");
    if (!built) {
      counts.skipped += 1;
      continue;
    }
    const outcome = await claimAndSend(service, tenant, {
      email: lead.email!.trim().toLowerCase(),
      templateName: TRIAL_MORNING,
      key: trialDayKey(lead.id, today),
      date: today,
      leadId: lead.id,
      text: built.text,
      link: built.link,
    });
    counts[outcome] += 1;
  }
}

/** Right after the trial form is signed: "your free trial class is booked". Never throws. */
export async function sendTrialBookedConfirmation(
  service: SupabaseClient,
  params: { tenantId: string; leadId: string },
): Promise<void> {
  try {
    const { data: tenantRow } = await service
      .from("tenants")
      .select(TRIAL_TENANT_COLUMNS)
      .eq("id", params.tenantId)
      .maybeSingle();
    const tenant = tenantRow as TrialTenant | null;
    const config = tenant ? parseTrialConfig(tenant.class_reminders) : null;
    if (!tenant || !config) return;
    const today = todayIn(FORM_TIME_ZONE);
    const date = nextTrialDate(config, today);
    if (!date) return;

    const { data: leadRow } = await service
      .from("leads")
      .select(LEAD_COLUMNS)
      .eq("id", params.leadId)
      .eq("tenant_id", tenant.id)
      .maybeSingle();
    const lead = leadRow as TrialLead | null;
    if (!lead || !lead.trial_waiver_evidence_id) return;
    const offeringId = trialOfferingId(config, lead.answers);
    const offering = (await loadOfferings(service, tenant.id, offeringId ? [offeringId] : [])).get(offeringId ?? "");
    if (!offering) return;

    const built = await buildFor(service, tenant, lead, offering, date, today, "booked");
    if (!built) return;
    await claimAndSend(service, tenant, {
      email: lead.email!.trim().toLowerCase(),
      templateName: TRIAL_BOOKED,
      // On the trial day it shares the morning email's key: one email, not two.
      key: date === today ? trialDayKey(lead.id, date) : `trial-booked:${lead.id}:${date}`,
      date,
      leadId: lead.id,
      text: built.text,
      link: built.link,
    });
  } catch (err) {
    console.error("[trial-send] booking confirmation failed (trial still booked)", err instanceof Error ? err.message : err);
  }
}
