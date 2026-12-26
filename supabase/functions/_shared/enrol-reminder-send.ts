/**
 * Sends the automatic enrol reminders (rules: enrol-reminders.ts) for one
 * studio. Called from run-class-reminders, which runs every 30 minutes through
 * the morning: each reminder is claimed once per lead and day in
 * notification_log (unique dunning_key), so later runs never send it twice.
 *
 * The email is the same fixed "reminder to enrol" as the Send enrol reminder
 * button (packages/shared/src/leadShare.ts), English then Hebrew, plus when the
 * class next meets and a one-click link to stop (marketing-unsubscribe, which
 * also stops the studio's other news to them).
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { sendHtmlEmail } from "./email-client.ts";
import { resolveTenantSender, type TenantSenderInput } from "./notification-from.ts";
import { tenantBaseUrl } from "./tenant-url.ts";
import { signUnsubscribeToken } from "./unsubscribe-token.ts";
import { enrolLinkUrl, enrolReminderEmail } from "./email-dist/leadShare.js";
import { parseEmailTexts } from "./email-dist/emailTexts.js";
import { addDays, classOnDate, formatDay, formatClassTime, type ReminderOffering, type ReminderSession } from "./class-reminders.ts";
import {
  ENROL_AUTO,
  ENROL_DAYS_BEFORE_CLASS,
  enrolReminderKey,
  enrolReminderToday,
  enrolRemindersOn,
  isOpenLead,
  startDay,
} from "./enrol-reminders.ts";
import type { TrialTenant } from "./trial-send.ts";
import { parseTrialConfig, saidYesToTrial, trialAnswerKey, trialOfferingId } from "./trial-reminders.ts";
import { studioDate } from "./email-dist/studioTime.js";
import { trialLeadIds } from "./platform-hq-leads.ts";

type Counts = { sent: number; skipped: number; failed: number };

const ENROLLED = ["active", "pending_payment"];
/** Leads older than this can't be in any reminder window (60 days after a trial within a month). */
const LOOKBACK_DAYS = 90;

/** "Noa Levi" -> "Noa"; a name the parent typed as "Noa and Tamar" stays whole. */
export function firstNameOf(name: string): string {
  const t = name.trim();
  if (/(,|&|\band\b|\sו)/.test(t)) return t;
  return t.split(/\s+/)[0] ?? t;
}

interface LeadRow {
  id: string;
  name: string | null;
  email: string | null;
  stage: string | null;
  created_at: string;
  offering_id: string | null;
  converted_engagement_id: string | null;
  answers: unknown;
  trial_requested_at: string | null;
  trial_waiver_evidence_id: string | null;
  child_name: string | null;
  trial_person_id: string | null;
}

interface TrialRow {
  lead_id: string;
  offering_id: string;
  trial_date: string | null;
}

interface OfferingRow extends ReminderOffering {
  season_id: string | null;
}

function lower(email: string | null | undefined): string {
  return (email ?? "").trim().toLowerCase();
}

/** Emails (lower case) of families already enrolled, or who turned email off. */
async function blockedEmails(service: SupabaseClient, tenantId: string, emails: string[]): Promise<Set<string>> {
  const blocked = new Set<string>();
  if (emails.length === 0) return blocked;
  const { data: peopleRows, error } = await service
    .from("people")
    .select("id, email, account_id")
    .eq("tenant_id", tenantId)
    .in("email", emails);
  if (error) throw error;
  const people = (peopleRows ?? []) as Array<{ id: string; email: string | null; account_id: string | null }>;
  if (people.length === 0) return blocked;
  const personIds = people.map((p) => p.id);

  // Their family accounts: as a member (account_id) or as the account's contact.
  const { data: ownedRows } = await service.from("accounts").select("id, person_id").eq("tenant_id", tenantId)
    .in("person_id", personIds);
  const accountsOf = new Map<string, Set<string>>();
  const addAccount = (personId: string, accountId: string | null) => {
    if (!accountId) return;
    const set = accountsOf.get(personId) ?? new Set<string>();
    set.add(accountId);
    accountsOf.set(personId, set);
  };
  for (const p of people) addAccount(p.id, p.account_id);
  for (const a of (ownedRows ?? []) as Array<{ id: string; person_id: string }>) addAccount(a.person_id, a.id);
  const accountIds = [...new Set([...accountsOf.values()].flatMap((s) => [...s]))];

  const { data: memberRows } = accountIds.length
    ? await service.from("people").select("id, account_id").eq("tenant_id", tenantId).in("account_id", accountIds)
    : { data: [] };
  const members = (memberRows ?? []) as Array<{ id: string; account_id: string }>;
  const candidateIds = [...new Set([...personIds, ...members.map((m) => m.id)])];
  const { data: engagementRows, error: engagementError } = await service
    .from("engagements")
    .select("person_id")
    .eq("tenant_id", tenantId)
    .in("person_id", candidateIds)
    .in("status", ENROLLED);
  if (engagementError) throw engagementError;
  const enrolledPeople = new Set(((engagementRows ?? []) as Array<{ person_id: string }>).map((e) => e.person_id));
  const enrolledAccounts = new Set(members.filter((m) => enrolledPeople.has(m.id)).map((m) => m.account_id));

  const [{ data: prefRows }, { data: consentRows }] = await Promise.all([
    service.from("contact_preferences").select("person_id, email_opted_in").eq("tenant_id", tenantId)
      .is("account_member_id", null).in("person_id", personIds),
    service.from("consent_records").select("person_id, granted, created_at").eq("tenant_id", tenantId)
      .eq("kind", "marketing_email").in("person_id", personIds).order("created_at", { ascending: false }),
  ]);
  const optedOut = new Set(
    ((prefRows ?? []) as Array<{ person_id: string; email_opted_in: boolean }>)
      .filter((p) => p.email_opted_in === false).map((p) => p.person_id),
  );
  const latestConsent = new Map<string, boolean>();
  for (const c of (consentRows ?? []) as Array<{ person_id: string; granted: boolean }>) {
    if (!latestConsent.has(c.person_id)) latestConsent.set(c.person_id, c.granted);
  }

  for (const p of people) {
    const enrolled = enrolledPeople.has(p.id) || [...(accountsOf.get(p.id) ?? [])].some((a) => enrolledAccounts.has(a));
    if (enrolled || optedOut.has(p.id) || latestConsent.get(p.id) === false) blocked.add(lower(p.email));
  }
  return blocked;
}

/** One studio's automatic enrol reminders for today. Throws only on a failed read. */
export async function runEnrolReminders(
  service: SupabaseClient,
  tenant: TrialTenant & { language_default?: string | null; email_texts?: unknown },
  today: string,
  isOff: (date: string) => boolean,
  counts: Counts,
): Promise<void> {
  if (!enrolRemindersOn(tenant.class_reminders)) return;
  // Only studios that run classes: nobody else has anything to enrol in.
  const { count: classCount, error: classError } = await service
    .from("offerings")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", tenant.id)
    .eq("offering_type", "class")
    .eq("status", "active");
  if (classError) throw classError;
  if (!classCount) return;

  const since = new Date(Date.now() - LOOKBACK_DAYS * 24 * 3600 * 1000).toISOString();
  const { data: leadRows, error: leadError } = await service
    .from("leads")
    .select(
      "id, name, email, stage, created_at, offering_id, converted_engagement_id, answers, trial_requested_at, trial_waiver_evidence_id, child_name, trial_person_id",
    )
    .eq("tenant_id", tenant.id)
    .not("email", "is", null)
    .not("stage", "in", "(won,lost)")
    .is("converted_engagement_id", null)
    .gte("created_at", since);
  if (leadError) throw leadError;
  // Trial studios in HQ are leads of OpalSwift, never sent a studio's enrol reminder.
  const trialStudios = await trialLeadIds(service, tenant.id);
  const leads = ((leadRows ?? []) as LeadRow[]).filter((l) => isOpenLead(l) && !trialStudios.has(l.id));
  if (leads.length === 0) return;
  const leadIds = leads.map((l) => l.id);

  const [{ data: trialRows, error: trialError }, { data: logRows, error: logError }, { data: leadConsentRows }] =
    await Promise.all([
      service.from("lead_trials").select("lead_id, offering_id, trial_date").eq("tenant_id", tenant.id)
        .in("lead_id", leadIds),
      service.from("notification_log").select("variables").eq("tenant_id", tenant.id)
        .eq("template_name", ENROL_AUTO).in("variables->>lead_id", leadIds)
        .in("status", ["pending", "sent", "delivered", "read"]),
      service.from("consent_records").select("lead_id, granted, created_at").eq("tenant_id", tenant.id)
        .eq("kind", "marketing_email").in("lead_id", leadIds).order("created_at", { ascending: false }),
    ]);
  if (trialError) throw trialError;
  if (logError) throw logError;

  const trialsOf = new Map<string, TrialRow[]>();
  for (const t of (trialRows ?? []) as TrialRow[]) trialsOf.set(t.lead_id, [...(trialsOf.get(t.lead_id) ?? []), t]);
  const sentCount = new Map<string, number>();
  for (const row of (logRows ?? []) as Array<{ variables: Record<string, unknown> | null }>) {
    const id = row.variables?.lead_id;
    if (typeof id === "string") sentCount.set(id, (sentCount.get(id) ?? 0) + 1);
  }
  const leadStopped = new Set<string>();
  const seenConsent = new Set<string>();
  for (const c of (leadConsentRows ?? []) as Array<{ lead_id: string; granted: boolean }>) {
    if (seenConsent.has(c.lead_id)) continue;
    seenConsent.add(c.lead_id);
    if (!c.granted) leadStopped.add(c.lead_id);
  }

  // Who it is about (owner, 16 Dec 2026: every reminder names the child): the child
  // on their trial form (a person with no email of her own), else the name on the
  // enquiry form.
  const trialPersonIds = [...new Set(leads.map((l) => l.trial_person_id).filter((id): id is string => !!id))];
  const { data: trialPeople } = trialPersonIds.length
    ? await service.from("people").select("id, name, email").eq("tenant_id", tenant.id).in("id", trialPersonIds)
    : { data: [] };
  const trialChild = new Map<string, string>();
  for (const p of (trialPeople ?? []) as Array<{ id: string; name: string | null; email: string | null }>) {
    if (!p.email && p.name?.trim()) trialChild.set(p.id, p.name.trim());
  }
  const childNamesOf = (lead: LeadRow): string[] => {
    const fromTrial = lead.trial_person_id ? trialChild.get(lead.trial_person_id) : undefined;
    const name = fromTrial ?? lead.child_name?.trim();
    return name ? [firstNameOf(name)] : [];
  };

  const blocked = await blockedEmails(service, tenant.id, [...new Set(leads.map((l) => lower(l.email)))]);

  // The studio's free trial setup (class_reminders.trial): its trial days and the
  // form's "Which class?" question, as the trial emails read them.
  const trialConfig = parseTrialConfig(tenant.class_reminders);
  const answerKey = trialAnswerKey(tenant.lead_form);
  const askedForTrial = (lead: LeadRow) =>
    lead.trial_requested_at !== null || lead.trial_waiver_evidence_id !== null || saidYesToTrial(answerKey, lead.answers);
  const enquiryDay = (lead: LeadRow) => studioDate(new Date(lead.created_at));
  // Their trial days: the studio-sent trials, plus the studio's trial days (on or after
  // the enquiry) when they asked for a trial on the form.
  const trialDaysOf = (lead: LeadRow): string[] => {
    const days = (trialsOf.get(lead.id) ?? []).map((t) => t.trial_date).filter((d): d is string => !!d);
    if (trialConfig && askedForTrial(lead)) {
      days.push(...trialConfig.dates.filter((d) => d >= enquiryDay(lead)));
    }
    return days;
  };

  // Their class: the one they asked about, else their latest trial's, else the
  // class they picked on the form.
  const classOf = (lead: LeadRow): string | null => {
    if (lead.offering_id) return lead.offering_id;
    const trials = [...(trialsOf.get(lead.id) ?? [])].sort((a, b) => (b.trial_date ?? "").localeCompare(a.trial_date ?? ""));
    if (trials[0]?.offering_id) return trials[0].offering_id;
    return trialConfig ? trialOfferingId(trialConfig, lead.answers) : null;
  };
  const offeringIds = [...new Set(leads.map(classOf).filter((id): id is string => !!id))];
  const offerings = new Map<string, OfferingRow>();
  if (offeringIds.length) {
    const { data: rows, error } = await service
      .from("offerings")
      .select("id, name, day_of_week, start_time, end_time, location, season_id, seasons(start_date, end_date)")
      .eq("tenant_id", tenant.id)
      .eq("status", "active")
      .in("id", offeringIds);
    if (error) throw error;
    for (const o of (rows ?? []) as Array<Record<string, unknown>>) {
      const season = (Array.isArray(o.seasons) ? o.seasons[0] : o.seasons) as
        | { start_date: string | null; end_date: string | null }
        | null;
      offerings.set(o.id as string, {
        id: o.id as string,
        name: o.name as string,
        day_of_week: (o.day_of_week as number | null) ?? null,
        start_time: (o.start_time as string | null) ?? null,
        end_time: (o.end_time as string | null) ?? null,
        location: (o.location as string | null) ?? null,
        season_id: (o.season_id as string | null) ?? null,
        season_start: season?.start_date ?? null,
        season_end: season?.end_date ?? null,
      });
    }
  }
  const lookDates = ENROL_DAYS_BEFORE_CLASS.map((d) => addDays(today, d));
  const { data: sessionRows } = offerings.size
    ? await service.from("offering_sessions").select("offering_id, session_date, start_time, end_time")
      .eq("tenant_id", tenant.id).in("offering_id", [...offerings.keys()]).in("session_date", lookDates)
    : { data: [] };
  const sessions = (sessionRows ?? []) as ReminderSession[];

  const origin = tenantBaseUrl(tenant as never);
  const sender = resolveTenantSender(tenant as unknown as TenantSenderInput);
  const studio = tenant.name;
  const emailedToday = new Set<string>();

  for (const lead of leads) {
    const email = lower(lead.email);
    if (!email || blocked.has(email) || leadStopped.has(lead.id) || emailedToday.has(email)) {
      counts.skipped += 1;
      continue;
    }
    const trialDays = trialDaysOf(lead);
    const offering = offerings.get(classOf(lead) ?? "") ?? null;
    const decision = enrolReminderToday({
      today,
      start: startDay(enquiryDay(lead), trialDays),
      trialAhead: trialDays.some((d) => d >= today),
      sentBefore: sentCount.get(lead.id) ?? 0,
      offering,
      sessions,
      isOff,
    });
    if (!decision.send) continue;

    let nextClass: { en: string; he: string } | null = null;
    if (offering && decision.classDate) {
      const c = classOnDate(offering, decision.classDate, sessions, isOff);
      if (c) {
        nextClass = {
          en: `${formatDay(decision.classDate, "en")}, ${formatClassTime(c.occurrence.start_time, "en")}`,
          he: `${formatDay(decision.classDate, "he")}, ${formatClassTime(c.occurrence.start_time, "he")}`,
        };
      }
    }

    let stopUrl: string;
    try {
      stopUrl = `${origin}/unsubscribe/${await signUnsubscribeToken(service, { v: 1, tid: tenant.id, lid: lead.id, ch: "email" })}`;
    } catch (err) {
      // No stop link, no email.
      console.error(`[enrol-reminders] ${tenant.id} stop link:`, err);
      counts.failed += 1;
      continue;
    }
    const url = enrolLinkUrl(origin, offering ? [{ id: offering.id, season_id: offering.season_id }] : null);
    const built = enrolReminderEmail({
      studio,
      recipientName: lead.name,
      url,
      colour: tenant.primary_color,
      classNames: offering ? [offering.name] : null,
      nextClass,
      stopUrl,
      // The studio's own words, when it wrote some (owner, 16 and 17 Dec 2026).
      words: parseEmailTexts(tenant.email_texts, "enrol_reminder"),
      childNames: childNamesOf(lead),
    });

    const { data: claim, error: claimError } = await service
      .from("notification_log")
      .insert({
        tenant_id: tenant.id,
        recipient_email: email,
        channel: "email",
        template_name: ENROL_AUTO,
        subject: built.subject,
        // The stop link is personal: never stored in the log.
        body_preview: built.text.split(stopUrl).join("[link]").slice(0, 200),
        status: "pending",
        variables: { dunning_key: enrolReminderKey(lead.id, today), lead_id: lead.id, class_date: decision.classDate },
      })
      .select("id")
      .single();
    if (claimError || !claim) {
      counts.skipped += 1;
      continue;
    }
    emailedToday.add(email);
    const claimId = (claim as { id: string }).id;
    try {
      const sent = await sendHtmlEmail({
        to: email,
        from: sender.from,
        replyTo: sender.replyTo,
        subject: built.subject,
        html: built.html,
        text: built.text,
      });
      await service.from("notification_log")
        .update({ status: "sent", sent_at: new Date().toISOString(), external_msg_id: sent.id ?? null })
        .eq("id", claimId);
      counts.sent += 1;
    } catch (err) {
      console.error(`[enrol-reminders] ${tenant.id}:`, err);
      await service.from("notification_log")
        .update({ status: "failed", failure_reason: String(err).slice(0, 500) })
        .eq("id", claimId);
      counts.failed += 1;
    }
  }
}
