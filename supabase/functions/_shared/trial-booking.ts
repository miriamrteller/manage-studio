/**
 * Free trials sent by the studio (owner, 2 Dec 2026). The public form is an
 * enquiry only; from a lead the studio sends a trial link for one or more
 * classes (lead_trials, one row per class). Each trial is the class's NEXT
 * meeting (days off skipped):
 *  - not for a girl already enrolled in that class, nor for one who has
 *    already had a trial in it (matched by the lead's email and family);
 *  - only while that meeting has places: the class's max_capacity less the
 *    enrolled students and the trials already on that day;
 *  - a full class: the lead joins its trial waiting list; when a place frees,
 *    the first in line is sent the trial link automatically (run-class-reminders).
 * A trial is booked once the lead's form is signed (leads.trial_waiver_evidence_id,
 * one form covers every class); an unsigned link holds its place for a few days.
 *
 * Everything is loaded once per studio (loadTrialData) and the rules are pure,
 * so a whole Leads page is worked out in a handful of queries.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { addDays, classOnDate, parseClassReminders, type ReminderOffering } from "./class-reminders.ts";
import { isSkippedHolidayIsoDate } from "./holidays.ts";
import { parseTrialConfig, trialOfferingIds, type TrialConfig } from "./trial-reminders.ts";
import { FORM_TIME_ZONE, todayIn } from "./email-dist/leadForm.js";

export type TrialState =
  | "enrolled" // already enrolled in that class
  | "tried" // already had a trial in that class
  | "booked" // trial booked (form signed), still to come
  | "sent" // trial link sent, not signed yet, still to come
  | "waitlisted" // on the class's trial waiting list
  | "available" // the next meeting has a place
  | "full" // the next meeting has no place
  | "no_date"; // the class has no coming meeting

export interface ClassTrialStatus {
  offeringId: string;
  state: TrialState;
  /** The booked, sent or offered day (booked, sent, waitlisted, available, full). */
  date: string | null;
  startTime: string | null;
  endTime: string | null;
  /** Places left on that day (available / full), null when the class has no limit. */
  placesLeft: number | null;
  /** The lead_trials row (booked, sent, waitlisted). */
  trialId: string | null;
}

export interface CapacityOffering extends ReminderOffering {
  max_capacity: number | null;
}

/** How far ahead to look for the next meeting. */
const LOOKAHEAD_DAYS = 120;
/** A meeting today is still offered until this many minutes before it starts. */
const SAME_DAY_CUTOFF_MINUTES = 60;
/** An unsigned trial link holds its place this long. */
export const UNSIGNED_HOLD_DAYS = 3;

function minutesOf(time: string): number {
  const [h = "0", m = "0"] = time.split(":");
  return Number(h) * 60 + Number(m);
}

/**
 * The class's next meeting on or after `today` that is not a day off, or null.
 * Today counts only until an hour before the class starts (`nowMinutes`, Israel time).
 */
export function nextMeeting(
  offering: ReminderOffering,
  today: string,
  nowMinutes: number,
  isOff: (date: string) => boolean,
): { date: string; startTime: string; endTime: string | null } | null {
  for (let i = 0; i <= LOOKAHEAD_DAYS; i++) {
    const date = addDays(today, i);
    const c = classOnDate(offering, date, [], isOff);
    if (!c || c.off) continue;
    if (i === 0 && nowMinutes > minutesOf(c.occurrence.start_time) - SAME_DAY_CUTOFF_MINUTES) continue;
    return { date, startTime: c.occurrence.start_time, endTime: c.occurrence.end_time };
  }
  return null;
}

/** Places left: the class limit less enrolled students and trials on that day. No limit = null. */
export function placesLeft(maxCapacity: number | null, enrolled: number, trialsThatDay: number): number | null {
  if (maxCapacity === null || maxCapacity <= 0) return null;
  return maxCapacity - enrolled - trialsThatDay;
}

export interface TrialLead {
  id: string;
  email: string | null;
  answers: unknown;
  offering_id: string | null;
  stage: string | null;
  trial_requested_at: string | null;
  trial_waiver_evidence_id: string | null;
}

export const TRIAL_LEAD_COLUMNS = "id, email, answers, offering_id, stage, trial_requested_at, trial_waiver_evidence_id";

export interface TrialRecord {
  id: string;
  lead_id: string;
  offering_id: string;
  trial_date: string | null;
  sent_at: string | null;
  waitlist_at: string | null;
  offered_at: string | null;
  /** From the lead. */
  email: string | null;
  signed: boolean;
  lost: boolean;
}

export interface TrialData {
  tenantId: string;
  config: TrialConfig | null;
  isOff: (date: string) => boolean;
  offerings: Map<string, CapacityOffering>;
  today: string;
  nowMinutes: number;
  /** Unsigned trial links sent at or after this keep their place. */
  holdFrom: string;
  /** Enrolled students (active or awaiting payment). */
  enrolled: Array<{ personId: string; offeringId: string }>;
  people: Array<{ id: string; email: string | null; account_id: string | null }>;
  accounts: Array<{ id: string; person_id: string | null }>;
  trials: TrialRecord[];
  /** Leads that signed a trial form without a lead_trials row (the one-off trial day, 2 Dec 2026). */
  legacySigned: Array<Pick<TrialLead, "id" | "email" | "answers" | "offering_id" | "trial_requested_at">>;
}

const norm = (email: string | null | undefined) => (email ?? "").trim().toLowerCase();

/** The classes trials can be sent for: the trial question's classes, else every scheduled class. */
export function trialClasses(data: Pick<TrialData, "config" | "offerings">): string[] {
  const configured = (data.config?.class_offerings ?? []).filter((id) => id && data.offerings.has(id));
  if (configured.length > 0) return [...new Set(configured)];
  return [...data.offerings.values()].filter((o) => o.day_of_week !== null && o.start_time).map((o) => o.id);
}

/** The classes the lead asked about: the class question's answer(s), else the lead's own class. */
export function interestedClasses(config: TrialConfig | null, lead: Pick<TrialLead, "answers" | "offering_id">): string[] {
  const ids = config ? trialOfferingIds(config, lead.answers) : [];
  if (lead.offering_id && !ids.includes(lead.offering_id)) ids.push(lead.offering_id);
  return ids;
}

/** Everyone in the family of the people with this email: themselves and their families' members. */
export function familyIds(data: Pick<TrialData, "people" | "accounts">, email: string): Set<string> {
  const wanted = norm(email);
  const ids = new Set<string>();
  const accounts = new Set<string>();
  if (!wanted) return ids;
  for (const p of data.people) {
    if (norm(p.email) !== wanted) continue;
    ids.add(p.id);
    if (p.account_id) accounts.add(p.account_id);
  }
  for (const a of data.accounts) if (a.person_id && ids.has(a.person_id)) accounts.add(a.id);
  for (const p of data.people) if (p.account_id && accounts.has(p.account_id)) ids.add(p.id);
  return ids;
}

/** Classes the family of this email is enrolled in. */
export function enrolledClasses(data: TrialData, email: string): Set<string> {
  const family = familyIds(data, email);
  return new Set(data.enrolled.filter((e) => family.has(e.personId)).map((e) => e.offeringId));
}

/** Classes someone with this email already had a trial in (signed, and the day has passed). */
export function triedClasses(data: TrialData, email: string): Set<string> {
  const wanted = norm(email);
  const out = new Set<string>();
  if (!wanted) return out;
  for (const t of data.trials) {
    if (t.signed && t.trial_date && t.trial_date < data.today && norm(t.email) === wanted) out.add(t.offering_id);
  }
  for (const l of data.legacySigned) {
    if (norm(l.email) !== wanted || !l.trial_requested_at) continue;
    if (todayIn(FORM_TIME_ZONE, new Date(l.trial_requested_at)) >= data.today) continue;
    for (const id of interestedClasses(data.config, l)) out.add(id);
  }
  return out;
}

/** True when this trial row holds a place on its day. */
function holdsPlace(t: TrialRecord, holdFrom: string): boolean {
  if (!t.trial_date || t.lost) return false;
  return t.signed || (t.sent_at !== null && t.sent_at >= holdFrom);
}

/** The class's next meeting and the places left on it (not counting `exceptLeadId`'s own trial). */
export function nextSlot(
  data: TrialData,
  offeringId: string,
  exceptLeadId: string | null,
): { date: string; startTime: string; endTime: string | null; placesLeft: number | null } | null {
  const offering = data.offerings.get(offeringId);
  if (!offering) return null;
  const meeting = nextMeeting(offering, data.today, data.nowMinutes, data.isOff);
  if (!meeting) return null;
  const enrolled = data.enrolled.filter((e) => e.offeringId === offeringId).length;
  const trials = data.trials.filter((t) =>
    t.offering_id === offeringId && t.trial_date === meeting.date && t.lead_id !== exceptLeadId &&
    holdsPlace(t, data.holdFrom)
  ).length;
  return { ...meeting, placesLeft: placesLeft(offering.max_capacity, enrolled, trials) };
}

/** Where a lead stands for a free trial in one class. */
export function classTrialStatus(data: TrialData, lead: TrialLead, offeringId: string): ClassTrialStatus {
  const offering = data.offerings.get(offeringId);
  const base = { offeringId, date: null, startTime: null, endTime: null, placesLeft: null, trialId: null };
  const email = norm(lead.email);
  if (email && enrolledClasses(data, email).has(offeringId)) return { ...base, state: "enrolled" };
  if (email && triedClasses(data, email).has(offeringId)) return { ...base, state: "tried" };

  const row = data.trials.find((t) => t.lead_id === lead.id && t.offering_id === offeringId);
  if (row?.trial_date && row.trial_date >= data.today) {
    return {
      ...base,
      state: lead.trial_waiver_evidence_id ? "booked" : "sent",
      date: row.trial_date,
      startTime: offering?.start_time ?? null,
      endTime: offering?.end_time ?? null,
      trialId: row.id,
    };
  }
  const slot = nextSlot(data, offeringId, lead.id);
  if (!slot) return { ...base, state: "no_date" };
  const shown = { ...base, date: slot.date, startTime: slot.startTime, endTime: slot.endTime, placesLeft: slot.placesLeft };
  if (row && !row.trial_date && row.waitlist_at && !row.offered_at) return { ...shown, state: "waitlisted", trialId: row.id };
  return { ...shown, state: slot.placesLeft === null || slot.placesLeft > 0 ? "available" : "full" };
}

export interface LeadTrialSummary {
  classes: ClassTrialStatus[];
  /** The classes the lead asked about, to tick first. */
  interested: string[];
  /**
   * Owner, 2 Dec 2026: no trial button for a girl already enrolled or who
   * already had a trial. False when every class she asked about is enrolled
   * or tried (or, if she asked about none, when none is left to try).
   */
  canSend: boolean;
}

export function leadTrialSummary(data: TrialData, lead: TrialLead): LeadTrialSummary {
  const ids = trialClasses(data);
  const interested = interestedClasses(data.config, lead).filter((id) => ids.includes(id));
  const classes = ids.map((id) => classTrialStatus(data, lead, id));
  const done = (s: ClassTrialStatus) => s.state === "enrolled" || s.state === "tried";
  const asked = classes.filter((c) => interested.includes(c.offeringId));
  const canSend = !!lead.email && lead.stage !== "lost" &&
    (asked.length > 0 ? !asked.every(done) : classes.some((c) => !done(c) && c.state !== "no_date"));
  return { classes, interested, canSend };
}

/**
 * The trial waiting lists, first come first served: while a class's next
 * meeting has a place, the first lead in line gets it. Returns the trials to
 * book and email (and counts each place as taken for the next in line).
 * Someone enrolled or tried meanwhile is skipped.
 */
export function waitlistOffers(data: TrialData, leads: Map<string, TrialLead>): Array<{ trial: TrialRecord; date: string }> {
  const out: Array<{ trial: TrialRecord; date: string }> = [];
  const waiting = data.trials
    .filter((t) => !t.trial_date && t.waitlist_at && !t.offered_at && !t.lost)
    .sort((a, b) => (a.waitlist_at! < b.waitlist_at! ? -1 : a.waitlist_at! > b.waitlist_at! ? 1 : 0));
  const now = new Date().toISOString();
  for (const t of waiting) {
    const lead = leads.get(t.lead_id);
    if (!lead?.email) continue;
    if (classTrialStatus(data, lead, t.offering_id).state !== "waitlisted") continue;
    const slot = nextSlot(data, t.offering_id, lead.id);
    if (!slot || (slot.placesLeft !== null && slot.placesLeft <= 0)) continue;
    out.push({ trial: { ...t }, date: slot.date });
    t.trial_date = slot.date;
    t.sent_at = now;
    t.offered_at = now;
  }
  return out;
}

// ---------------------------------------------------------------------------
// I/O
// ---------------------------------------------------------------------------

function israelNowMinutes(now = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: FORM_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

function rows<T>(result: { data: unknown; error: { message: string } | null }): T[] {
  if (result.error) throw new Error(result.error.message);
  return (result.data ?? []) as T[];
}

export async function loadTrialData(service: SupabaseClient, tenantId: string): Promise<TrialData> {
  const { data: tenant } = await service.from("tenants").select("class_reminders").eq("id", tenantId).maybeSingle();
  const raw = (tenant as { class_reminders?: unknown } | null)?.class_reminders;
  const reminders = parseClassReminders(raw);
  const closed = new Set(reminders.closed_dates);

  const [offeringRows, engagementRows, peopleRows, accountRows, trialRows, legacyRows] = await Promise.all([
    service.from("offerings")
      .select("id, name, day_of_week, start_time, end_time, location, max_capacity, seasons(start_date, end_date)")
      .eq("tenant_id", tenantId).eq("status", "active"),
    service.from("engagements").select("person_id, offering_id")
      .eq("tenant_id", tenantId).in("status", ["active", "pending_payment"]).not("offering_id", "is", null),
    service.from("people").select("id, email, account_id").eq("tenant_id", tenantId),
    service.from("accounts").select("id, person_id").eq("tenant_id", tenantId),
    service.from("lead_trials")
      .select("id, lead_id, offering_id, trial_date, sent_at, waitlist_at, offered_at, leads!inner(email, stage, trial_waiver_evidence_id)")
      .eq("tenant_id", tenantId),
    service.from("leads").select("id, email, answers, offering_id, trial_requested_at")
      .eq("tenant_id", tenantId).not("trial_waiver_evidence_id", "is", null),
  ]);

  const offerings = new Map<string, CapacityOffering>();
  for (const o of rows<Record<string, unknown>>(offeringRows)) {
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
      season_start: season?.start_date ?? null,
      season_end: season?.end_date ?? null,
      max_capacity: typeof o.max_capacity === "number" ? o.max_capacity : null,
    });
  }

  const trials: TrialRecord[] = rows<Record<string, unknown>>(trialRows).map((t) => {
    const lead = (Array.isArray(t.leads) ? t.leads[0] : t.leads) as
      | { email: string | null; stage: string | null; trial_waiver_evidence_id: string | null }
      | null;
    return {
      id: t.id as string,
      lead_id: t.lead_id as string,
      offering_id: t.offering_id as string,
      trial_date: (t.trial_date as string | null) ?? null,
      sent_at: (t.sent_at as string | null) ?? null,
      waitlist_at: (t.waitlist_at as string | null) ?? null,
      offered_at: (t.offered_at as string | null) ?? null,
      email: lead?.email ?? null,
      signed: !!lead?.trial_waiver_evidence_id,
      lost: lead?.stage === "lost",
    };
  });
  const withRows = new Set(trials.map((t) => t.lead_id));

  return {
    tenantId,
    config: parseTrialConfig(raw),
    isOff: (date) => closed.has(date) || isSkippedHolidayIsoDate(date),
    offerings,
    today: todayIn(FORM_TIME_ZONE),
    nowMinutes: israelNowMinutes(),
    holdFrom: new Date(Date.now() - UNSIGNED_HOLD_DAYS * 24 * 3600 * 1000).toISOString(),
    enrolled: rows<{ person_id: string; offering_id: string }>(engagementRows)
      .map((e) => ({ personId: e.person_id, offeringId: e.offering_id })),
    people: rows(peopleRows),
    accounts: rows(accountRows),
    trials,
    legacySigned: rows<TrialData["legacySigned"][number]>(legacyRows).filter((l) => !withRows.has(l.id)),
  };
}

/** Books the trial (one row per lead and class) and records the request on the lead. Returns the row id. */
export async function bookTrial(
  service: SupabaseClient,
  tenantId: string,
  params: { leadId: string; offeringId: string; date: string; fromWaitlist?: boolean },
): Promise<string> {
  const now = new Date().toISOString();
  const { data, error } = await service
    .from("lead_trials")
    .upsert({
      tenant_id: tenantId,
      lead_id: params.leadId,
      offering_id: params.offeringId,
      trial_date: params.date,
      sent_at: now,
      offered_at: params.fromWaitlist ? now : null,
      updated_at: now,
    }, { onConflict: "lead_id,offering_id" })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Could not book the trial");
  await service.from("leads").update({ trial_requested_at: now }).eq("id", params.leadId).eq("tenant_id", tenantId);
  return (data as { id: string }).id;
}

/** A full class: the lead joins its trial waiting list (keeping their place in line if already on it). */
export async function joinTrialWaitlist(
  service: SupabaseClient,
  tenantId: string,
  params: { leadId: string; offeringId: string; existing: TrialRecord | null },
): Promise<string> {
  const now = new Date().toISOString();
  const e = params.existing;
  const keep = e && !e.trial_date && e.waitlist_at && !e.offered_at ? e.waitlist_at : null;
  const { data, error } = await service
    .from("lead_trials")
    .upsert({
      tenant_id: tenantId,
      lead_id: params.leadId,
      offering_id: params.offeringId,
      trial_date: null,
      sent_at: null,
      waitlist_at: keep ?? now,
      offered_at: null,
      updated_at: now,
    }, { onConflict: "lead_id,offering_id" })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Could not add to the waiting list");
  return (data as { id: string }).id;
}
