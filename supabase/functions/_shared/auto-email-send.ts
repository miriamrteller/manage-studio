/**
 * The studio's own automatic emails (owner, 22 Dec 2026), sent by run-auto-emails every morning.
 * Rules and words: packages/shared/src/autoEmails.ts (via email-dist).
 *
 * For each email a studio switched on, and each send day today's run covers (today, plus the
 * Shabbat or holiday just before it, whose emails moved to today), it works out the day the event
 * must fall on and finds who it is for:
 *   enrolled     enrolments in a class made that day (still holding a place)
 *   first_class  the first time their class met (or meets) on or after the enrolment
 *   trial_class  the free trials the studio sent for that day
 *   birthday     current pupils born on that day of the year
 *   last_visit   enrolments that ended that day, or appointments and projects that day, with
 *                nothing booked or enrolled since
 *   booking      appointments and projects on that day
 *   first_booking  a client's first appointment or project, booked that day
 *   anniversary  appointments and projects a year before that day
 *
 * One email per family, rule and event day, naming every child it is about. Each person (or
 * enquiry) is claimed first in notification_log (unique dunning_key), so a later run never
 * sends it twice. Anyone who turned email off is skipped. News and offers go only to people
 * whose latest marketing consent is yes, with "פרסומת" in the subject and the unsubscribe footer.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { sendHtmlEmail } from "./email-client.ts";
import { resolveTenantSender, type TenantSenderInput } from "./notification-from.ts";
import { tenantBaseUrl } from "./tenant-url.ts";
import { signUnsubscribeToken } from "./unsubscribe-token.ts";
import { loadMarketingFooterContext } from "./marketing.ts";
import {
  AUTO_EMAIL_TEMPLATE,
  autoEmailKey,
  autoEmailSendDaysFor,
  anniversaryBookingDays,
  autoEmailBirthdayForPupils,
  autoEmailGiftCode,
  autoEmailWordsReady,
  birthdayIn,
  buildAutoEmail,
  eventDayFor,
  type AutoEmailRule,
} from "./email-dist/autoEmails.js";
import { studioDate, studioDayStart, studioTimeOfDay } from "./email-dist/studioTime.js";
import { personGetsReminders } from "./email-dist/personStatus.js";
import type { Language } from "./email-dist/i18n/languages.js";
import { isSkippedHolidayIsoDate } from "./email-dist/lib/holidays.js";
import { addDays, classOnDate, formatClassTime, formatDay, parseClassReminders, type ReminderOffering, type ReminderSession } from "./class-reminders.ts";

export type Counts = { sent: number; skipped: number; failed: number };

/** Enrolments that hold a place. */
const ENROLLED = ["active", "pending_payment"];
/** Enrolments that have ended. */
const ENDED = ["cancelled", "withdrawn"];
/** Enrolments and bookings still open (never the hidden shop records, status 'shop'). */
const OPEN = ["pending_payment", "active", "admin_review", "pending_offer", "pending_waiver"];
/** How far back a first class is looked for (an enrolment made long before its class starts). */
const FIRST_CLASS_LOOKBACK_DAYS = 200;

export interface AutoEmailTenant extends Record<string, unknown> {
  id: string;
  name: string;
  primary_color: string | null;
  class_reminders: unknown;
  /** Settings › Business › Classes. */
  teaches_classes?: boolean | null;
  currency?: string | null;
}

type Service = SupabaseClient;

interface OfferingInfo extends ReminderOffering {
  offering_type: string | null;
}

/** One person (or enquiry) an email is due for, for one event day. */
export interface Due {
  /** Unique within the rule: the person's or the enquiry's id. */
  subjectId: string;
  eventDay: string;
  /** The person it is about (pupil or client); null for an enquiry. */
  personId: string | null;
  /** An enquiry (trial class): its own email and name. */
  lead?: { id: string; email: string; name: string | null };
  offeringId: string | null;
  /** The class or booking line, per language. */
  about: { en: string; he: string } | null;
}

/** "16:30" on a day, in both languages. */
function dayAndTime(name: string, day: string, time: string | null): { en: string; he: string } {
  const at = (lang: Language) => (time ? `${formatDay(day, lang)}, ${formatClassTime(time, lang)}` : formatDay(day, lang));
  return { en: `${name} · ${at("en")}`, he: `${name} · ${at("he")}` };
}

/** A whole studio day as a UTC range (from inclusive; rows are also checked with studioDate). */
function roughRange(day: string): { from: string; to: string } {
  return { from: studioDayStart(day), to: studioDayStart(addDays(day, 1)) };
}

async function loadOfferings(service: Service, tenantId: string, ids: string[]): Promise<Map<string, OfferingInfo>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await service
    .from("offerings")
    .select("id, name, offering_type, day_of_week, start_time, end_time, location, seasons(start_date, end_date)")
    .in("id", ids)
    .eq("tenant_id", tenantId);
  if (error) throw error;
  const out = new Map<string, OfferingInfo>();
  for (const o of (data ?? []) as Array<Record<string, unknown>>) {
    const season = (Array.isArray(o.seasons) ? o.seasons[0] : o.seasons) as { start_date: string | null; end_date: string | null } | null;
    out.set(o.id as string, {
      id: o.id as string,
      name: (o.name as string) ?? "",
      offering_type: (o.offering_type as string | null) ?? null,
      day_of_week: (o.day_of_week as number | null) ?? null,
      start_time: (o.start_time as string | null) ?? null,
      end_time: (o.end_time as string | null) ?? null,
      location: (o.location as string | null) ?? null,
      season_start: season?.start_date ?? null,
      season_end: season?.end_date ?? null,
    });
  }
  return out;
}

interface EngagementRow {
  id: string;
  person_id: string;
  offering_id: string;
  status: string;
  created_at: string;
  cancelled_at: string | null;
  updated_at: string;
  booked_starts_at: string | null;
}

const ENGAGEMENT_COLUMNS = "id, person_id, offering_id, status, created_at, cancelled_at, updated_at, booked_starts_at";

/** Finds who one rule is due for on one event day. Exported for tests through the finders below. */
export async function findDue(
  service: Service,
  tenant: AutoEmailTenant,
  rule: AutoEmailRule,
  eventDay: string,
): Promise<Due[]> {
  const only = rule.offering_id;
  const tenantId = tenant.id;
  const isClass = (o: OfferingInfo | undefined) => o?.offering_type === "class";
  const config = parseClassReminders(tenant.class_reminders);
  const closed = new Set(config.closed_dates);
  const isOff = (d: string) => closed.has(d) || isSkippedHolidayIsoDate(d);

  switch (rule.event) {
    case "enrolled": {
      const r = roughRange(eventDay);
      let q = service.from("engagements").select(ENGAGEMENT_COLUMNS).eq("tenant_id", tenantId).in("status", ENROLLED)
        .gte("created_at", r.from).lt("created_at", r.to);
      if (only) q = q.eq("offering_id", only);
      const { data, error } = await q;
      if (error) throw error;
      const rows = ((data ?? []) as EngagementRow[]).filter((e) => studioDate(new Date(e.created_at)) === eventDay);
      const offerings = await loadOfferings(service, tenantId, [...new Set(rows.map((e) => e.offering_id))]);
      return rows.filter((e) => isClass(offerings.get(e.offering_id))).map((e) => ({
        subjectId: e.person_id,
        eventDay,
        personId: e.person_id,
        offeringId: e.offering_id,
        about: { en: offerings.get(e.offering_id)!.name, he: offerings.get(e.offering_id)!.name },
      }));
    }

    case "first_class": {
      // Enrolments made before the event day (a class can start long after enrolling).
      let q = service.from("engagements").select(ENGAGEMENT_COLUMNS).eq("tenant_id", tenantId).in("status", ENROLLED)
        .gte("created_at", `${addDays(eventDay, -FIRST_CLASS_LOOKBACK_DAYS)}T00:00:00Z`)
        .lte("created_at", `${addDays(eventDay, 1)}T23:59:59Z`);
      if (only) q = q.eq("offering_id", only);
      const { data, error } = await q;
      if (error) throw error;
      const rows = (data ?? []) as EngagementRow[];
      const offerings = await loadOfferings(service, tenantId, [...new Set(rows.map((e) => e.offering_id))]);
      const candidates = rows.filter((e) => {
        const o = offerings.get(e.offering_id);
        return isClass(o) && studioDate(new Date(e.created_at)) <= eventDay;
      });
      if (candidates.length === 0) return [];
      const earliest = candidates.map((e) => studioDate(new Date(e.created_at))).sort()[0];
      const { data: sessionRows } = await service
        .from("offering_sessions")
        .select("offering_id, session_date, start_time, end_time")
        .eq("tenant_id", tenantId)
        .in("offering_id", [...new Set(candidates.map((e) => e.offering_id))])
        .gte("session_date", earliest)
        .lte("session_date", eventDay);
      const sessions = (sessionRows ?? []) as ReminderSession[];
      const out: Due[] = [];
      for (const e of candidates) {
        const o = offerings.get(e.offering_id)!;
        const c = classOnDate(o, eventDay, sessions, isOff);
        if (!c || c.off) continue;
        // The first time it meets on or after the enrolment day: no earlier meeting between them.
        const from = studioDate(new Date(e.created_at));
        let earlier = false;
        for (let d = from; d < eventDay; d = addDays(d, 1)) {
          const m = classOnDate(o, d, sessions, isOff);
          if (m && !m.off) {
            earlier = true;
            break;
          }
        }
        if (earlier) continue;
        out.push({
          subjectId: e.person_id,
          eventDay,
          personId: e.person_id,
          offeringId: o.id,
          about: dayAndTime(o.name, eventDay, c.occurrence.start_time),
        });
      }
      return out;
    }

    case "trial_class": {
      let q = service.from("lead_trials").select("lead_id, offering_id, trial_date").eq("tenant_id", tenantId)
        .eq("trial_date", eventDay);
      if (only) q = q.eq("offering_id", only);
      const { data, error } = await q;
      if (error) throw error;
      const trials = (data ?? []) as Array<{ lead_id: string; offering_id: string; trial_date: string }>;
      if (trials.length === 0) return [];
      const { data: leadRows, error: leadError } = await service.from("leads").select("id, name, email, stage")
        .eq("tenant_id", tenantId).in("id", [...new Set(trials.map((t) => t.lead_id))]);
      if (leadError) throw leadError;
      const leads = new Map(((leadRows ?? []) as Array<{ id: string; name: string | null; email: string | null; stage: string | null }>)
        .map((l) => [l.id, l]));
      const offerings = await loadOfferings(service, tenantId, [...new Set(trials.map((t) => t.offering_id))]);
      const out: Due[] = [];
      for (const t of trials) {
        const lead = leads.get(t.lead_id);
        const email = lead?.email?.trim().toLowerCase();
        if (!lead || !email || lead.stage === "lost") continue;
        const o = offerings.get(t.offering_id);
        const c = o ? classOnDate(o, eventDay, [], () => false) : null;
        out.push({
          subjectId: `lead:${lead.id}`,
          eventDay,
          personId: null,
          lead: { id: lead.id, email, name: lead.name },
          offeringId: t.offering_id,
          about: o ? dayAndTime(o.name, eventDay, c?.occurrence.start_time ?? null) : null,
        });
      }
      return out;
    }

    case "birthday": {
      // Class studios: current pupils (enrolled now), in the chosen class when there is one.
      // Every other studio: each client with a birthday saved (owner, 29 Dec 2026). Clients
      // marked inactive are left out when sending, as for every other event.
      let peopleQ = service.from("people").select("id, date_of_birth").eq("tenant_id", tenantId)
        .not("date_of_birth", "is", null);
      if (autoEmailBirthdayForPupils(tenant.teaches_classes)) {
        let q = service.from("engagements").select("person_id, offering_id").eq("tenant_id", tenantId).in("status", ENROLLED);
        if (only) q = q.eq("offering_id", only);
        const { data, error } = await q;
        if (error) throw error;
        const enrolled = (data ?? []) as Array<{ person_id: string; offering_id: string }>;
        const personIds = [...new Set(enrolled.map((e) => e.person_id))];
        if (personIds.length === 0) return [];
        peopleQ = peopleQ.in("id", personIds);
      }
      const { data: people, error: peopleError } = await peopleQ;
      if (peopleError) throw peopleError;
      const year = Number(eventDay.slice(0, 4));
      return ((people ?? []) as Array<{ id: string; date_of_birth: string }>)
        .filter((p) => birthdayIn(p.date_of_birth, year) === eventDay)
        .map((p) => ({ subjectId: p.id, eventDay, personId: p.id, offeringId: null, about: null }));
    }

    case "last_visit": {
      // Ended enrolments (that day) and appointments or projects (that day).
      const r = roughRange(eventDay);
      let endedQ = service.from("engagements").select(ENGAGEMENT_COLUMNS).eq("tenant_id", tenantId).in("status", ENDED)
        .gte("updated_at", r.from);
      let bookedQ = service.from("engagements").select(ENGAGEMENT_COLUMNS).eq("tenant_id", tenantId)
        .in("status", OPEN).gte("booked_starts_at", r.from).lt("booked_starts_at", r.to);
      if (only) {
        endedQ = endedQ.eq("offering_id", only);
        bookedQ = bookedQ.eq("offering_id", only);
      }
      const [{ data: endedRows, error: endedError }, { data: bookedRows, error: bookedError }] = await Promise.all([endedQ, bookedQ]);
      if (endedError) throw endedError;
      if (bookedError) throw bookedError;
      const offerings = await loadOfferings(service, tenantId, [
        ...new Set([...(endedRows ?? []), ...(bookedRows ?? [])].map((e) => (e as EngagementRow).offering_id)),
      ]);
      const ended = ((endedRows ?? []) as EngagementRow[]).filter((e) =>
        isClass(offerings.get(e.offering_id)) && studioDate(new Date(e.cancelled_at ?? e.updated_at)) === eventDay
      );
      const booked = ((bookedRows ?? []) as EngagementRow[]).filter((e) =>
        !isClass(offerings.get(e.offering_id)) && e.booked_starts_at && studioDate(new Date(e.booked_starts_at)) === eventDay
      );
      const people = [...new Set([...ended, ...booked].map((e) => e.person_id))];
      if (people.length === 0) return [];
      // Nothing since: no class place held now and no appointment or project after that day.
      const { data: laterRows, error: laterError } = await service.from("engagements")
        .select("person_id, status, booked_starts_at, offering_id").eq("tenant_id", tenantId).in("person_id", people)
        .in("status", OPEN);
      if (laterError) throw laterError;
      const laterOfferings = await loadOfferings(service, tenantId, [
        ...new Set(((laterRows ?? []) as Array<{ offering_id: string }>).map((e) => e.offering_id)),
      ]);
      const busy = new Set<string>();
      for (const e of (laterRows ?? []) as Array<{ person_id: string; status: string; booked_starts_at: string | null; offering_id: string }>) {
        const o = laterOfferings.get(e.offering_id);
        if (isClass(o) && ENROLLED.includes(e.status)) busy.add(e.person_id);
        if (!isClass(o) && e.booked_starts_at && studioDate(new Date(e.booked_starts_at)) > eventDay) busy.add(e.person_id);
      }
      return people.filter((p) => !busy.has(p)).map((p) => ({ subjectId: p, eventDay, personId: p, offeringId: null, about: null }));
    }

    case "booking": {
      const r = roughRange(eventDay);
      let q = service.from("engagements").select(ENGAGEMENT_COLUMNS).eq("tenant_id", tenantId).in("status", ENROLLED)
        .gte("booked_starts_at", r.from).lt("booked_starts_at", r.to);
      if (only) q = q.eq("offering_id", only);
      const { data, error } = await q;
      if (error) throw error;
      const rows = ((data ?? []) as EngagementRow[]).filter((e) =>
        e.booked_starts_at && studioDate(new Date(e.booked_starts_at)) === eventDay
      );
      const offerings = await loadOfferings(service, tenantId, [...new Set(rows.map((e) => e.offering_id))]);
      return rows.filter((e) => !isClass(offerings.get(e.offering_id))).map((e) => ({
        // One email per booking: a client with two bookings that day hears about each.
        subjectId: e.id,
        eventDay,
        personId: e.person_id,
        offeringId: e.offering_id,
        about: dayAndTime(offerings.get(e.offering_id)?.name ?? "", eventDay, studioTimeOfDay(new Date(e.booked_starts_at!))),
      }));
    }

    case "first_booking": {
      // Appointments and projects booked that day by a client with no earlier one.
      const r = roughRange(eventDay);
      let q = service.from("engagements").select(ENGAGEMENT_COLUMNS).eq("tenant_id", tenantId).in("status", ENROLLED)
        .gte("created_at", r.from).lt("created_at", r.to);
      if (only) q = q.eq("offering_id", only);
      const { data, error } = await q;
      if (error) throw error;
      const dayRows = ((data ?? []) as EngagementRow[]).filter((e) => studioDate(new Date(e.created_at)) === eventDay);
      const offerings = await loadOfferings(service, tenantId, [...new Set(dayRows.map((e) => e.offering_id))]);
      const rows = dayRows.filter((e) => !isClass(offerings.get(e.offering_id)));
      const people = [...new Set(rows.map((e) => e.person_id))];
      if (people.length === 0) return [];
      // Any appointment or project of theirs made before that day (cancelled ones too; never the
      // hidden shop records) means this was not their first.
      const { data: earlierRows, error: earlierError } = await service.from("engagements")
        .select("person_id, offering_id, status, created_at").eq("tenant_id", tenantId).in("person_id", people)
        .lt("created_at", r.from);
      if (earlierError) throw earlierError;
      const earlier = ((earlierRows ?? []) as Array<{ person_id: string; offering_id: string; status: string }>)
        .filter((e) => e.status !== "shop");
      const earlierOfferings = await loadOfferings(service, tenantId, [...new Set(earlier.map((e) => e.offering_id))]);
      const booked = new Set(earlier.filter((e) => !isClass(earlierOfferings.get(e.offering_id))).map((e) => e.person_id));
      const firstOf = new Map<string, EngagementRow>();
      for (const e of rows) if (!booked.has(e.person_id) && !firstOf.has(e.person_id)) firstOf.set(e.person_id, e);
      return [...firstOf.values()].map((e) => ({
        // One welcome per client, whatever they booked first.
        subjectId: e.person_id,
        eventDay,
        personId: e.person_id,
        offeringId: e.offering_id,
        about: { en: offerings.get(e.offering_id)!.name, he: offerings.get(e.offering_id)!.name },
      }));
    }

    case "anniversary": {
      // Appointments and projects a year before that day (still booked, not cancelled).
      const rows: EngagementRow[] = [];
      for (const day of anniversaryBookingDays(eventDay)) {
        const r = roughRange(day);
        let q = service.from("engagements").select(ENGAGEMENT_COLUMNS).eq("tenant_id", tenantId).in("status", ENROLLED)
          .gte("booked_starts_at", r.from).lt("booked_starts_at", r.to);
        if (only) q = q.eq("offering_id", only);
        const { data, error } = await q;
        if (error) throw error;
        rows.push(...((data ?? []) as EngagementRow[]).filter((e) =>
          e.booked_starts_at && studioDate(new Date(e.booked_starts_at)) === day
        ));
      }
      const offerings = await loadOfferings(service, tenantId, [...new Set(rows.map((e) => e.offering_id))]);
      return rows.filter((e) => !isClass(offerings.get(e.offering_id))).map((e) => ({
        // One email per appointment or project.
        subjectId: e.id,
        eventDay,
        personId: e.person_id,
        offeringId: e.offering_id,
        about: { en: offerings.get(e.offering_id)?.name ?? "", he: offerings.get(e.offering_id)?.name ?? "" },
      }));
    }
  }
}

interface Recipient {
  /** The person the email goes to (null for an enquiry). */
  contactId: string | null;
  leadId: string | null;
  email: string;
  name: string | null;
}

/** Who gets the email about each person: their own email, else their family's main contact. */
async function resolveRecipients(service: Service, tenantId: string, personIds: string[]): Promise<{
  recipientOf: Map<string, Recipient>;
  nameOf: Map<string, string | null>;
  statusOf: Map<string, string | null>;
}> {
  const recipientOf = new Map<string, Recipient>();
  const nameOf = new Map<string, string | null>();
  const statusOf = new Map<string, string | null>();
  if (personIds.length === 0) return { recipientOf, nameOf, statusOf };
  const { data: peopleRows, error } = await service.from("people").select("id, name, email, account_id, status")
    .eq("tenant_id", tenantId).in("id", personIds);
  if (error) throw error;
  // Studios paying OpalSwift are HQ clients, but never get HQ's own automatic client emails.
  const { data: platformRows, error: platformError } = await service.from("platform_hq_clients").select("hq_person_id")
    .eq("hq_tenant_id", tenantId).in("hq_person_id", personIds);
  if (platformError) throw platformError;
  const platformClients = new Set(((platformRows ?? []) as Array<{ hq_person_id: string }>).map((r) => r.hq_person_id));
  const people = ((peopleRows ?? []) as Array<
    { id: string; name: string | null; email: string | null; account_id: string | null; status?: string | null }
  >).filter((p) => !platformClients.has(p.id));
  const accountIds = [...new Set(people.map((p) => p.account_id).filter((id): id is string => !!id))];
  const { data: accountRows } = accountIds.length
    ? await service.from("accounts").select("id, person_id").eq("tenant_id", tenantId).in("id", accountIds)
    : { data: [] };
  const contactOfAccount = new Map(((accountRows ?? []) as Array<{ id: string; person_id: string | null }>).map((a) => [a.id, a.person_id]));
  const contactIds = [...new Set([...contactOfAccount.values()].filter((id): id is string => !!id))];
  const { data: contactRows } = contactIds.length
    ? await service.from("people").select("id, name, email").eq("tenant_id", tenantId).in("id", contactIds)
    : { data: [] };
  const contacts = new Map(((contactRows ?? []) as Array<{ id: string; name: string | null; email: string | null }>).map((c) => [c.id, c]));
  for (const p of people) {
    nameOf.set(p.id, p.name);
    statusOf.set(p.id, p.status ?? null);
    const own = p.email?.trim().toLowerCase();
    if (own) {
      recipientOf.set(p.id, { contactId: p.id, leadId: null, email: own, name: p.name });
      continue;
    }
    const contactId = p.account_id ? contactOfAccount.get(p.account_id) : null;
    const contact = contactId ? contacts.get(contactId) : undefined;
    const email = contact?.email?.trim().toLowerCase();
    if (contact && email) recipientOf.set(p.id, { contactId: contact.id, leadId: null, email, name: contact.name });
  }
  return { recipientOf, nameOf, statusOf };
}

function firstNameOf(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

/** What sends and signs; tests pass stand-ins. */
export interface AutoEmailDeps {
  send: typeof sendHtmlEmail;
  signToken: typeof signUnsubscribeToken;
  makeGiftCode?: typeof makeGiftCode;
}

const DEFAULT_DEPS: AutoEmailDeps = { send: sendHtmlEmail, signToken: signUnsubscribeToken, makeGiftCode };

/**
 * A client's own gift code (owner, 29 Dec 2026): a studio coupon for their email only, used
 * once, working until `lastDay`, so it is taken wherever the studio's coupons are. A code that
 * is already taken is tried again with new letters.
 */
export async function makeGiftCode(
  service: Service,
  tenantId: string,
  rule: AutoEmailRule,
  email: string,
  lastDay: string,
): Promise<string> {
  if (rule.gift?.type !== "discount") throw new Error("not a discount gift");
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = autoEmailGiftCode(Math.random);
    const { error } = await service.from("class_discount_coupons").insert({
      tenant_id: tenantId,
      code,
      unit: rule.gift.unit,
      value: rule.gift.value,
      applies_to: "first_payment",
      max_uses: 1,
      only_email: email.trim().toLowerCase(),
      valid_until: lastDay,
      note: `Gift: ${rule.name}`.slice(0, 200),
    });
    if (!error) return code;
    if (error.code !== "23505") throw error;
  }
  throw new Error("no free gift code");
}

/** One studio: every switched-on own email for today's run. Throws only on a failed read. */
export async function runAutoEmails(
  service: Service,
  tenant: AutoEmailTenant,
  rules: AutoEmailRule[],
  today: string,
  counts: Counts,
  deps: AutoEmailDeps = DEFAULT_DEPS,
): Promise<void> {
  const sender = resolveTenantSender(tenant as unknown as TenantSenderInput);
  const origin = tenantBaseUrl(tenant as never);
  let footerDetails: string | null = null;

  for (const rule of rules) {
    if (!rule.enabled || !autoEmailWordsReady(rule.words)) continue;
    // Today, plus the Shabbat or holiday just before it, but never a day before it was switched on.
    const sendDays = autoEmailSendDaysFor(today, rule.enabled_since);
    const dues: Due[] = [];
    for (const day of sendDays) {
      dues.push(...await findDue(service, tenant, rule, eventDayFor(day, rule.direction, rule.days)));
    }
    if (dues.length === 0) continue;

    const personIds = [...new Set(dues.map((d) => d.personId).filter((id): id is string => !!id))];
    const { recipientOf, nameOf, statusOf } = await resolveRecipients(service, tenant.id, personIds);
    // Inactive or withdrawn people get nothing (the same rule as every automatic reminder), except
    // an email meant for people who left ("We miss you"), which the studio sees goes to them too.
    const forPeopleWhoLeft = rule.event === "last_visit";

    // Who said no to email, and (for news and offers) who agreed to it.
    const contactIds = [...new Set([...recipientOf.values()].map((r) => r.contactId).filter((id): id is string => !!id))];
    const leadIds = [...new Set(dues.map((d) => d.lead?.id).filter((id): id is string => !!id))];
    const { data: prefRows } = contactIds.length
      ? await service.from("contact_preferences").select("person_id, email_opted_in").eq("tenant_id", tenant.id)
        .is("account_member_id", null).in("person_id", contactIds)
      : { data: [] };
    const emailOff = new Set(
      ((prefRows ?? []) as Array<{ person_id: string; email_opted_in: boolean }>).filter((p) => p.email_opted_in === false)
        .map((p) => p.person_id),
    );
    const marketing = rule.kind === "marketing";
    const agreed = new Set<string>();
    const leadAnswer = new Map<string, boolean>();
    if (contactIds.length) {
      // Latest marketing answer per person (also the trial enquiries' "no" below).
      const { data: optedIn, error: optError } = marketing
        ? await service.rpc("marketing_optins", { p_tenant_id: tenant.id, p_person_ids: contactIds, p_kind: "marketing_email" })
        : { data: [], error: null };
      if (optError) throw optError;
      for (const id of (optedIn ?? []) as string[]) agreed.add(id);
    }
    if (leadIds.length) {
      const { data: consentRows } = await service.from("consent_records").select("lead_id, granted, created_at")
        .eq("tenant_id", tenant.id).eq("kind", "marketing_email").in("lead_id", leadIds).order("created_at", { ascending: false });
      for (const c of (consentRows ?? []) as Array<{ lead_id: string; granted: boolean }>) {
        if (!leadAnswer.has(c.lead_id)) leadAnswer.set(c.lead_id, c.granted);
      }
    }
    if (marketing && footerDetails === null) {
      const ctx = await loadMarketingFooterContext(service, tenant.id);
      footerDetails = [tenant.name, ctx.address, ctx.phone].filter(Boolean).join(", ");
    }

    // One email per recipient and event day, about every person it is due for.
    const groups = new Map<string, { recipient: Recipient; items: Due[] }>();
    for (const due of dues) {
      const recipient: Recipient | undefined = due.lead
        ? { contactId: null, leadId: due.lead.id, email: due.lead.email, name: due.lead.name }
        : due.personId
        ? recipientOf.get(due.personId)
        : undefined;
      const stopped = !forPeopleWhoLeft && due.personId !== null && !personGetsReminders(statusOf.get(due.personId));
      const blocked = stopped || !recipient ||
        (recipient.contactId !== null && emailOff.has(recipient.contactId)) ||
        (recipient.leadId !== null && leadAnswer.get(recipient.leadId) === false) ||
        (marketing && (recipient.contactId !== null ? !agreed.has(recipient.contactId) : leadAnswer.get(recipient.leadId!) !== true));
      if (blocked) {
        counts.skipped += 1;
        continue;
      }
      const key = `${recipient.email}|${due.eventDay}`;
      const group = groups.get(key) ?? { recipient, items: [] };
      group.items.push(due);
      groups.set(key, group);
    }

    for (const { recipient, items } of groups.values()) {
      // Claim each person first: the unique index refuses a second claim for the same event day.
      const claimed: Array<{ id: string; due: Due }> = [];
      for (const due of items) {
        const { data: claim, error: claimError } = await service
          .from("notification_log")
          .insert({
            tenant_id: tenant.id,
            recipient_person_id: recipient.contactId,
            recipient_email: recipient.email,
            channel: "email",
            template_name: AUTO_EMAIL_TEMPLATE,
            subject: rule.words.subject.en || rule.words.subject.he,
            status: "pending",
            variables: {
              dunning_key: autoEmailKey(rule.id, due.subjectId, due.eventDay),
              auto_email_id: rule.id,
              event_day: due.eventDay,
              person_id: due.personId,
              lead_id: due.lead?.id ?? null,
              purpose: rule.kind,
            },
          })
          .select("id")
          .single();
        if (claimError || !claim) {
          counts.skipped += 1;
          continue;
        }
        claimed.push({ id: (claim as { id: string }).id, due });
      }
      if (claimed.length === 0) continue;
      const ids = claimed.map((c) => c.id);

      try {
        let unsubscribeUrl: string | null = null;
        if (marketing) {
          const token = await deps.signToken(
            service,
            recipient.contactId ? { v: 1, tid: tenant.id, pid: recipient.contactId, ch: "email" } : { v: 1, tid: tenant.id, lid: recipient.leadId!, ch: "email" },
          );
          unsubscribeUrl = `${origin}/unsubscribe/${token}`;
        }
        // Children it is about, when the email goes to their parent.
        const forNames = claimed
          .map((c) => c.due.personId)
          .filter((id): id is string => !!id && id !== recipient.contactId)
          .map((id) => firstNameOf(nameOf.get(id)))
          .filter(Boolean);
        const abouts = [...new Map(claimed.map((c) => c.due.about).filter((a): a is { en: string; he: string } => !!a).map((a) => [a.en, a])).values()];
        // A gift (news and offers only): a discount is this client's own code, for their email, used once.
        const gift = marketing && rule.gift
          ? {
            gift: rule.gift,
            code: rule.gift.type === "discount"
              ? await (deps.makeGiftCode ?? makeGiftCode)(service, tenant.id, rule, recipient.email, addDays(today, rule.gift.days))
              : null,
            lastDay: addDays(today, rule.gift.days),
            currency: tenant.currency ?? null,
            url: origin,
            birthday: rule.event === "birthday",
          }
          : null;
        const built = buildAutoEmail({
          gift,
          studio: tenant.name,
          recipientName: recipient.name,
          words: rule.words,
          forNames,
          about: abouts.length ? { en: abouts.map((a) => a.en).join("\n"), he: abouts.map((a) => a.he).join("\n") } : null,
          colour: tenant.primary_color,
          marketing: unsubscribeUrl ? { details: footerDetails ?? tenant.name, unsubscribeUrl } : null,
        });
        const sent = await deps.send({
          to: recipient.email,
          from: sender.from,
          replyTo: sender.replyTo,
          subject: built.subject,
          html: built.html,
          text: built.text,
        });
        await service.from("notification_log")
          .update({
            status: "sent",
            sent_at: new Date().toISOString(),
            external_msg_id: sent.id ?? null,
            subject: built.subject,
            // The unsubscribe link is personal: never stored in the log.
            body_preview: (unsubscribeUrl ? built.text.split(unsubscribeUrl).join("[link]") : built.text).slice(0, 200),
          })
          .in("id", ids);
        counts.sent += 1;
      } catch (err) {
        console.error(`[auto-emails] ${tenant.id} ${rule.id}:`, err);
        await service.from("notification_log")
          .update({ status: "failed", failure_reason: String(err).slice(0, 500) })
          .in("id", ids);
        counts.failed += 1;
      }
    }
  }
}
