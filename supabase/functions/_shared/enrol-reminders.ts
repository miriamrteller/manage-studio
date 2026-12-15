/**
 * Automatic enrol reminders (owner, 13 Dec 2026): people who came to a trial
 * class or sent an enquiry, but have not enrolled, get a short "reminder to
 * enrol" email, timed before their class where we know it.
 *
 * On for every studio that has classes (owner, 15 Dec 2026: what she asks for
 * ships switched on). A studio can switch them off in Notifications ->
 * Automatic emails (tenants.class_reminders.enrol = false).
 * run-class-reminders sends them (enrol-reminder-send.ts).
 *
 * The rules (pure, no I/O):
 *  - who: an open lead (not won, not lost, not linked to an enrolment) with an
 *    email, whose family is not already enrolled, who has not stopped these
 *    emails or the studio's news;
 *  - from when: the day after the enquiry, or the day after their trial class
 *    (nothing before or on the trial day: the trial emails cover that);
 *  - when, if we know their class and when it meets: 3 days before the class
 *    and the day before it;
 *  - when we don't: 2, 7 and 14 days after the enquiry or trial;
 *  - at most 3 reminders in all, and none after 60 days (long enough to reach
 *    the first classes of a new season, owner 15 Dec 2026).
 */
import { addDays, classOnDate, type ReminderOffering, type ReminderSession } from "./class-reminders.ts";

export const ENROL_AUTO = "enrol_reminder_auto";
export const ENROL_MAX_REMINDERS = 3;
export const ENROL_WINDOW_DAYS = 60;
/** Days before the class meets on which a reminder goes. */
export const ENROL_DAYS_BEFORE_CLASS = [3, 1] as const;
/** Days after the enquiry or trial, when we don't know when their class meets. */
export const ENROL_DAYS_AFTER = [2, 7, 14] as const;

/** Lead stages that are still open (class and photographer pipelines). */
const CLOSED_STAGES = new Set(["won", "lost"]);

/** On unless the studio switched them off (class_reminders.enrol = false). */
export function enrolRemindersOn(raw: unknown): boolean {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return obj.enrol !== false;
}

export interface EnrolLead {
  id: string;
  stage: string | null;
  email: string | null;
  converted_engagement_id: string | null;
}

/** An open lead we could remind at all (before looking at dates). */
export function isOpenLead(lead: EnrolLead): boolean {
  return !!lead.email?.trim() && !lead.converted_engagement_id && !CLOSED_STAGES.has(lead.stage ?? "");
}

/** The day the reminders count from: the later of the enquiry day and the last trial day. */
export function startDay(enquiryDay: string, trialDays: ReadonlyArray<string | null>): string {
  return trialDays.reduce<string>((latest, d) => (d && d > latest ? d : latest), enquiryDay);
}

export type EnrolDecision =
  | { send: true; classDate: string | null }
  | { send: false; reason: "too_soon" | "too_late" | "enough" | "not_today" | "trial_ahead" };

/**
 * Whether today is a reminder day for this lead.
 * `trialAhead`: they have a trial class today or later (wait until after it).
 * `sentBefore`: how many automatic reminders they already had.
 * `offering`: their class, when known; `isOff`: holidays and the studio's closed days.
 */
export function enrolReminderToday(input: {
  today: string;
  start: string;
  trialAhead: boolean;
  sentBefore: number;
  offering: ReminderOffering | null;
  sessions: ReminderSession[];
  isOff: (date: string) => boolean;
}): EnrolDecision {
  const { today, start, offering, sessions, isOff } = input;
  if (input.trialAhead) return { send: false, reason: "trial_ahead" };
  if (input.sentBefore >= ENROL_MAX_REMINDERS) return { send: false, reason: "enough" };
  if (today <= start) return { send: false, reason: "too_soon" };
  if (today > addDays(start, ENROL_WINDOW_DAYS)) return { send: false, reason: "too_late" };

  if (offering && hasSchedule(offering, sessions, today)) {
    for (const before of ENROL_DAYS_BEFORE_CLASS) {
      const date = addDays(today, before);
      const c = classOnDate(offering, date, sessions, isOff);
      if (c && !c.off) return { send: true, classDate: date };
    }
    return { send: false, reason: "not_today" };
  }
  for (const after of ENROL_DAYS_AFTER) {
    if (today === addDays(start, after)) return { send: true, classDate: null };
  }
  return { send: false, reason: "not_today" };
}

/**
 * A class we can time reminders by: a weekly day and time in a season that has
 * not ended, or a dated session in the days we look at. Otherwise the reminders
 * go by days after the enquiry instead.
 */
function hasSchedule(o: ReminderOffering, sessions: ReminderSession[], today: string): boolean {
  if (o.day_of_week !== null && o.start_time !== null && (!o.season_end || o.season_end >= today)) return true;
  return sessions.some((s) => s.offering_id === o.id);
}

/** notification_log once-key: one automatic reminder per lead per day. */
export function enrolReminderKey(leadId: string, today: string): string {
  return `enrol-auto:${leadId}:${today}`;
}
