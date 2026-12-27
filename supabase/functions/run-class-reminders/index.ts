/**
 * run-class-reminders — daily pg_cron job (…_class_reminders.sql), early morning in Israel.
 *
 * For each studio that switched them on (tenants.class_reminders):
 *  - morning: today's class reminder to each enrolled family, with the time,
 *    where (the class's location) and what to wear;
 *  - no_class: 6 days ahead (the day after the previous weekly class), "no class on <day>" when the class would meet
 *    that day but it is a skipped holiday or one of the studio's closed dates.
 *
 * Sent to the family's account contact, English then Hebrew. Skips anyone who opted out of email; the
 * no-class notice also honours "class cancellations" off. Each email is
 * claimed in notification_log first (unique per studio, recipient, kind, date
 * and enrolment), so a retry or an overlapping run never sends twice.
 *
 * Also, on each free trial date (class_reminders.trial), the trial-morning
 * email to everyone who asked for the trial (_shared/trial-send.ts). Runs
 * every 30 minutes through the morning; every email is claimed once, so later
 * runs only reach people who enrolled or booked since.
 *
 * Also, unless switched off (class_reminders.enrol = false), the automatic enrol
 * reminders to people who enquired or came to a trial but have not enrolled
 * (_shared/enrol-reminders.ts, owner 13 Dec 2026).
 *
 * Every email is English first, then Hebrew (owner, 2 Dec 2026).
 *
 * Auth: x-cron-secret / Bearer CRON_SECRET. Fails closed when unset.
 */
import { internalError, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { rejectUnlessCron } from "../_shared/edge-runtime/cron-auth.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { EMAIL_TEMPLATE_NAMES, sendRenderedEmail } from "../_shared/email-send.ts";
import { resolveTenantSender, type TenantSenderInput } from "../_shared/notification-from.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { isSkippedHolidayIsoDate } from "../_shared/email-dist/lib/holidays.js";
import {
  addDays,
  classOnDate,
  familyMorningReminderEmail,
  hasClassAfter,
  familyNoClassEmail,
  parseClassReminders,
  whereFor,
  type ReminderOffering,
  type ReminderSession,
} from "../_shared/class-reminders.ts";
import { bilingualEmail } from "../_shared/bilingual-email.ts";
import { runTrialMorning, runTrialWaitlist, TRIAL_TENANT_COLUMNS, type TrialTenant } from "../_shared/trial-send.ts";
import { runEnrolReminders } from "../_shared/enrol-reminder-send.ts";
import { studioDate } from "../_shared/email-dist/studioTime.js";
import { classEmailGoesToPupil } from "../_shared/person-reminders.ts";
import { languageOf, pickText, type Language } from "../_shared/email-dist/i18n/languages.js";
import { classEmailsNotSentText } from "../_shared/class-emails-not-sent.ts";
import { ownWordsFor } from "../_shared/email-dist/emailTexts.js";
import { RUNNING_CLASS_STATUSES } from "../_shared/email-dist/enrolmentStatuses.js";

const MORNING = "class_reminder_morning";
const NO_CLASS = "class_no_class_notice";
// 6, not 7: a weekly class's notice goes out the day after the previous
// class (Wednesday class -> Thursday notice), not on class day itself.
const NOTICE_DAYS_AHEAD = 6;
const ENROLLED = ["active", "pending_payment"];

interface TenantRow extends TrialTenant {
  language_default: string | null;
}

Deno.serve(withMonitoring("run-class-reminders", async (req) => {
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
  const denied = rejectUnlessCron(req);
  if (denied) return denied;

  const service = createServiceClient();
  const today = studioDate();
  const noticeDate = addDays(today, NOTICE_DAYS_AHEAD);

  const { data: tenantRows, error: tenantError } = await service
    .from("tenants")
    .select(`${TRIAL_TENANT_COLUMNS}, language_default, email_texts`)
    .or(
      "class_reminders->>morning.eq.true,class_reminders->>no_class.eq.true,class_reminders->trial.not.is.null," +
        // Enrol reminders are on unless switched off (missing key = on).
        "class_reminders->>enrol.is.null,class_reminders->>enrol.eq.true",
    );
  if (tenantError) return internalError("run-class-reminders", tenantError);

  const counts = { sent: 0, skipped: 0, failed: 0 };
  for (const tenant of (tenantRows ?? []) as TenantRow[]) {
    const failedBefore = counts.failed;
    try {
      await runTenant(service, tenant, today, noticeDate, counts);
    } catch (err) {
      console.error(`[run-class-reminders] ${tenant.id}:`, err);
      counts.failed += 1;
    }
    try {
      await runTrialMorning(service, tenant, today, counts);
    } catch (err) {
      console.error(`[run-class-reminders] ${tenant.id} trial:`, err);
      counts.failed += 1;
    }
    try {
      await runTrialWaitlist(service, tenant, counts);
    } catch (err) {
      console.error(`[run-class-reminders] ${tenant.id} trial waiting list:`, err);
      counts.failed += 1;
    }
    try {
      const config = parseClassReminders(tenant.class_reminders);
      const closed = new Set(config.closed_dates);
      await runEnrolReminders(service, tenant, today, (d) => closed.has(d) || isSkippedHolidayIsoDate(d), counts);
    } catch (err) {
      console.error(`[run-class-reminders] ${tenant.id} enrol reminders:`, err);
      counts.failed += 1;
    }
    if (counts.failed > failedBefore) await alertStudio(tenant, counts.failed - failedBefore);
  }
  return jsonResponse({ studios: (tenantRows ?? []).length, ...counts });
}));

type Service = ReturnType<typeof createServiceClient>;

async function runTenant(
  service: Service,
  tenant: TenantRow,
  today: string,
  noticeDate: string,
  counts: { sent: number; skipped: number; failed: number },
): Promise<void> {
  const config = parseClassReminders(tenant.class_reminders);
  const closed = new Set(config.closed_dates);
  const isOff = (date: string) => closed.has(date) || isSkippedHolidayIsoDate(date);

  const { data: offeringRows, error: offeringError } = await service
    .from("offerings")
    .select("id, name, day_of_week, start_time, end_time, location, seasons(start_date, end_date)")
    .eq("tenant_id", tenant.id)
    // A full class still runs: its families get their reminders too (bug, 27 Dec 2026).
    .in("status", [...RUNNING_CLASS_STATUSES]);
  if (offeringError) throw offeringError;
  const offerings: ReminderOffering[] = ((offeringRows ?? []) as Array<Record<string, unknown>>).map((o) => {
    const season = (Array.isArray(o.seasons) ? o.seasons[0] : o.seasons) as
      | { start_date: string | null; end_date: string | null }
      | null;
    return {
      id: o.id as string,
      name: o.name as string,
      day_of_week: (o.day_of_week as number | null) ?? null,
      start_time: (o.start_time as string | null) ?? null,
      end_time: (o.end_time as string | null) ?? null,
      location: (o.location as string | null) ?? null,
      season_start: season?.start_date ?? null,
      season_end: season?.end_date ?? null,
    };
  });
  if (offerings.length === 0) return;

  const { data: sessionRows } = await service
    .from("offering_sessions")
    .select("offering_id, session_date, start_time, end_time")
    .eq("tenant_id", tenant.id)
    // From today on: today's and the notice day's classes, and whether a class meets after a day off.
    .gte("session_date", today)
    .lte("session_date", addDays(today, 400));
  const sessions = (sessionRows ?? []) as ReminderSession[];

  // What to send: [kind, date, offering, start, end]
  const jobs: Array<{
    kind: string;
    date: string;
    offering: ReminderOffering;
    start: string;
    end: string | null;
    /** No-class notice only: the class doesn't meet again after this day. */
    last?: boolean;
  }> = [];
  for (const o of offerings) {
    if (config.morning) {
      const c = classOnDate(o, today, sessions, isOff);
      if (c && !c.off) jobs.push({ kind: MORNING, date: today, offering: o, start: c.occurrence.start_time, end: c.occurrence.end_time });
    }
    if (config.no_class) {
      const c = classOnDate(o, noticeDate, sessions, isOff);
      if (c && c.off) {
        jobs.push({
          kind: NO_CLASS,
          date: noticeDate,
          offering: o,
          start: c.occurrence.start_time,
          end: c.occurrence.end_time,
          last: !hasClassAfter(o, noticeDate, sessions, isOff),
        });
      }
    }
  }
  if (jobs.length === 0) return;

  const offeringIds = [...new Set(jobs.map((j) => j.offering.id))];
  const { data: engagementRows, error: engagementError } = await service
    .from("engagements")
    .select("id, offering_id, person_id")
    .eq("tenant_id", tenant.id)
    .in("offering_id", offeringIds)
    .in("status", ENROLLED);
  if (engagementError) throw engagementError;
  const engagements = (engagementRows ?? []) as Array<{ id: string; offering_id: string; person_id: string }>;
  if (engagements.length === 0) return;

  const { data: studentRows } = await service
    .from("people")
    .select("id, name, account_id, status")
    .eq("tenant_id", tenant.id)
    .in("id", [...new Set(engagements.map((e) => e.person_id))]);
  const students = new Map(
    ((studentRows ?? []) as Array<{ id: string; name: string | null; account_id: string | null; status: string | null }>).map((p) => [p.id, p]),
  );

  const accountIds = [...new Set([...students.values()].map((s) => s.account_id).filter((id): id is string => Boolean(id)))];
  const { data: accountRows } = accountIds.length
    ? await service.from("accounts").select("id, person_id").eq("tenant_id", tenant.id).in("id", accountIds)
    : { data: [] };
  const accounts = new Map(((accountRows ?? []) as Array<{ id: string; person_id: string | null }>).map((a) => [a.id, a]));

  const contactIds = [...new Set([...accounts.values()].map((a) => a.person_id).filter((id): id is string => Boolean(id)))];
  const [{ data: contactRows }, { data: prefRows }] = contactIds.length
    ? await Promise.all([
      service.from("people").select("id, name, email").eq("tenant_id", tenant.id).in("id", contactIds),
      service
        .from("contact_preferences")
        .select("person_id, email_opted_in, notify_offering_cancellation, language")
        .eq("tenant_id", tenant.id)
        .is("account_member_id", null)
        .in("person_id", contactIds),
    ])
    : [{ data: [] }, { data: [] }];
  const contacts = new Map(((contactRows ?? []) as Array<{ id: string; name: string | null; email: string | null }>).map((p) => [p.id, p]));
  const prefs = new Map(
    ((prefRows ?? []) as Array<{ person_id: string; email_opted_in: boolean; notify_offering_cancellation: boolean; language: string | null }>)
      .map((p) => [p.person_id, p]),
  );

  const sender = resolveTenantSender(tenant as unknown as TenantSenderInput);

  // One email per family, kind and day, naming every child it is about (owner,
  // 16 Dec 2026). Each child's enrolment is still claimed on its own row (the
  // unique index), so a later run only ever adds a child not yet reminded.
  type Item = { job: (typeof jobs)[number]; engagement: (typeof engagements)[number]; studentName: string | null };
  const families = new Map<string, { contact: { id: string; name: string | null }; email: string; items: Item[] }>();
  for (const job of jobs) {
    for (const engagement of engagements.filter((e) => e.offering_id === job.offering.id)) {
      const student = students.get(engagement.person_id);
      // Inactive pupils get no morning reminder (owner rule, 22 Dec 2026), but the no-class
      // notice still goes to anyone holding a place, so nobody comes to a closed studio.
      if (!student || !classEmailGoesToPupil(job.kind === NO_CLASS ? "no_class" : "morning", student.status)) {
        counts.skipped += 1;
        continue;
      }
      const account = student?.account_id ? accounts.get(student.account_id) : undefined;
      const contact = account?.person_id ? contacts.get(account.person_id) : undefined;
      const email = contact?.email?.trim().toLowerCase();
      const pref = contact ? prefs.get(contact.id) : undefined;
      if (!contact || !email || pref?.email_opted_in === false || (job.kind === NO_CLASS && pref?.notify_offering_cancellation === false)) {
        counts.skipped += 1;
        continue;
      }
      // The parent enrolled herself (e.g. the women's class): no child name.
      const studentName = student && student.id !== contact.id ? student.name : null;
      const key = `${job.kind}|${job.date}|${email}`;
      const family = families.get(key) ?? { contact, email, items: [] };
      family.items.push({ job, engagement, studentName });
      families.set(key, family);
    }
  }

  for (const { contact, email, items } of families.values()) {
    const { kind, date } = items[0].job;
    // Owner, 2 Dec 2026: English first, then Hebrew, for everyone.
    const lang = "en" as const;
    const build = (l: Language, list: Item[]) => {
      const classes = list.map((it) => ({
        studentName: it.studentName,
        className: it.job.offering.name,
        startTime: it.job.start,
        endTime: it.job.end,
        location: whereFor(config, l, it.job.offering.location),
      }));
      return kind === MORNING
        ? familyMorningReminderEmail({
          lang: l,
          parentName: contact.name,
          date,
          classes,
          wear: pickText({ en: config.wear_en, he: config.wear_he }, l),
          studio: tenant.name,
          words: ownWordsFor(tenant.email_texts, "class_morning", l),
        })
        : familyNoClassEmail({
          lang: l,
          parentName: contact.name,
          date,
          classes,
          studio: tenant.name,
          words: ownWordsFor(tenant.email_texts, "no_class", l),
          noNextClass: list.every((it) => it.job.last === true),
        });
    };
    const preview = bilingualEmail(build("en", items), build("he", items));

    // Claim first: the unique index makes a second claim for the same enrolment and day fail.
    const claimed: Array<{ id: string; item: Item }> = [];
    for (const item of items) {
      const { data: claim, error: claimError } = await service
        .from("notification_log")
        .insert({
          tenant_id: tenant.id,
          recipient_person_id: contact.id,
          recipient_email: email,
          channel: "email",
          template_name: kind,
          subject: preview.subject,
          body_preview: preview.body.slice(0, 200),
          status: "pending",
          variables: { class_date: date, engagement_id: item.engagement.id, offering_id: item.job.offering.id },
        })
        .select("id")
        .single();
      if (claimError || !claim) {
        counts.skipped += 1;
        continue;
      }
      claimed.push({ id: (claim as { id: string }).id, item });
    }
    if (claimed.length === 0) continue;
    const ids = claimed.map((c) => c.id);
    const list = claimed.map((c) => c.item);
    const built = bilingualEmail(build("en", list), build("he", list));

    try {
      const sent = await sendRenderedEmail({
        to: email,
        from: sender.from,
        replyTo: sender.replyTo,
        subject: built.subject,
        renderInput: {
          templateName: EMAIL_TEMPLATE_NAMES.ADMIN_ANNOUNCEMENT,
          language: lang,
          schoolName: tenant.name,
          tenantColors: {
            primary_color: tenant.primary_color ?? undefined,
            accent_color: tenant.accent_color ?? undefined,
          },
          variables: { subject: built.subject, body: built.body },
        },
      });
      await service.from("notification_log")
        .update({
          status: "sent",
          sent_at: new Date().toISOString(),
          external_msg_id: sent.id ?? null,
          subject: built.subject,
          body_preview: built.body.slice(0, 200),
        })
        .in("id", ids);
      counts.sent += 1;
    } catch (err) {
      console.error(`[run-class-reminders] ${tenant.id} ${kind}:`, err);
      await service.from("notification_log")
        .update({ status: "failed", failure_reason: String(err).slice(0, 500) })
        .in("id", ids);
      counts.failed += 1;
    }
  }
}

/** Owner, 2 Dec 2026: tell the studio when automatic class emails could not go out. Never throws. */
async function alertStudio(tenant: TenantRow, failed: number): Promise<void> {
  try {
    const sender = resolveTenantSender(tenant as unknown as TenantSenderInput);
    const language = languageOf(tenant.language_default, "he");
    const { subject, body } = classEmailsNotSentText(language, failed);
    await sendRenderedEmail({
      to: sender.replyTo,
      from: sender.from,
      replyTo: sender.replyTo,
      subject,
      renderInput: {
        templateName: EMAIL_TEMPLATE_NAMES.ADMIN_ANNOUNCEMENT,
        language,
        schoolName: tenant.name,
        tenantColors: {
          primary_color: tenant.primary_color ?? undefined,
          accent_color: tenant.accent_color ?? undefined,
        },
        variables: { subject, body },
      },
    });
  } catch (err) {
    console.error(`[run-class-reminders] ${tenant.id} studio alert failed:`, err);
  }
}
