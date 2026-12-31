import { DatabaseFailedError, mustRead } from "../edge-runtime/must-read.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import {
  computeTermPrice,
  parseTermPriceSnapshot,
  termClassDates,
  type PayPlan,
  type TermPrice,
  type TermPriceSnapshot,
  type TermPricingRules,
} from "../email-dist/termPricing.js";
import { withOwnMonthlyPrice } from "../email-dist/classCharge.js";
import { isSkippedHolidayIsoDate } from "../email-dist/lib/holidays.js";
import { parseClassReminders } from "../class-reminders.ts";
import { amountInputFromMinor } from "../email-dist/money.js";
import { studioDate } from "../email-dist/studioTime.js";

/**
 * Term pricing loader (owner decision, 24 Nov 2026): gathers what packages/shared termPricing
 * needs for one enrolment. Null = the class is not term-priced (no price per class, no weekday
 * or no season), so the old monthly price applies unchanged.
 */

const DEFAULT_RULES: TermPricingRules = {
  upfront_discount_pct: 0,
  round_minor: 500,
  early_enrol_by: null,
  early_until: null,
  sibling_discount_pct: 0,
  sibling_from: 2,
};

/** Statuses that count as "enrolled" this term (sisters); a withdrawn one still counts for the early price. */
const ENROLLED_STATUSES = ["active", "pending_payment", "pending_waiver"];

interface TermEngagementRow {
  id: string;
  tenant_id: string;
  person_id: string;
  offering_id: string;
  season_id: string | null;
  created_at: string;
  own_monthly_minor: number | null;
  own_upfront_minor: number | null;
  offering: {
    price_per_class_minor: number | null;
    early_price_per_class_minor: number | null;
    min_price_per_class_minor: number | null;
    day_of_week: number | null;
    season_id: string | null;
  } | null;
}

export interface LoadedTermPrice {
  price: TermPrice;
  trialPaymentId: string | null;
}

export async function loadTermPrice(
  service: SupabaseClient,
  engagementId: string,
  now: Date = new Date(),
): Promise<LoadedTermPrice | null> {
  // As few waits as the reads allow: each one is a full trip to the database and back, and a studio's
  // Owed list works this out for every place waiting for its first payment.
  // Every read must answer: a price worked out without one of them would be saved and charged.
  const data = mustRead(
    await service
      .from("engagements")
      .select(
        "id, tenant_id, person_id, offering_id, season_id, created_at, own_monthly_minor, own_upfront_minor, " +
          "offering:offerings(price_per_class_minor, early_price_per_class_minor, min_price_per_class_minor, day_of_week, season_id)",
      )
      .eq("id", engagementId)
      .maybeSingle(),
    "the enrolment",
  );
  const engagement = data as unknown as TermEngagementRow | null;
  if (!engagement) return null;
  const tenantId = engagement.tenant_id as string;
  const offering = engagement.offering;
  const pricePerClass = (offering?.price_per_class_minor as number | null | undefined) ?? null;
  const dayOfWeek = (offering?.day_of_week as number | null | undefined) ?? null;
  const seasonId = (engagement.season_id as string | null) ?? (offering?.season_id as string | null) ?? null;
  if (!pricePerClass || dayOfWeek === null || !seasonId) return null;

  const [seasonRead, tenantRead, rulesRead, personRead] = await Promise.all([
    service.from("seasons").select("start_date, end_date").eq("id", seasonId).maybeSingle(),
    service.from("tenants").select("class_reminders").eq("id", tenantId).maybeSingle(),
    service
      .from("tenant_term_pricing")
      .select(
        "upfront_discount_pct, round_minor, early_enrol_by, early_until, sibling_discount_pct, sibling_from, trial_offering_id",
      )
      .eq("tenant_id", tenantId)
      .maybeSingle(),
    service.from("people").select("account_id").eq("id", engagement.person_id).maybeSingle(),
  ]);
  const season = mustRead(seasonRead, "the season");
  const tenant = mustRead(tenantRead, "the studio's closed days");
  const rulesRow = mustRead(rulesRead, "the term's price rules");
  const person = mustRead(personRead, "the family account");
  if (!season) return null;

  const closed = new Set(parseClassReminders(tenant?.class_reminders).closed_dates);
  const classDates = termClassDates({
    dayOfWeek,
    termStart: season.start_date as string,
    termEnd: season.end_date as string,
    from: studioDate(now),
    isOff: (d) => closed.has(d) || isSkippedHolidayIsoDate(d),
  });

  const rules: TermPricingRules = rulesRow
    ? {
        upfront_discount_pct: Number(rulesRow.upfront_discount_pct) || 0,
        round_minor: Number(rulesRow.round_minor) || 500,
        early_enrol_by: (rulesRow.early_enrol_by as string | null) ?? null,
        early_until: (rulesRow.early_until as string | null) ?? null,
        sibling_discount_pct: Number(rulesRow.sibling_discount_pct) || 0,
        sibling_from: Number(rulesRow.sibling_from) || 2,
      }
    : DEFAULT_RULES;

  const trialOfferingId = (rulesRow?.trial_offering_id as string | null | undefined) ?? null;
  const trialAsked = trialOfferingId
    ? paidTrial(service, { tenantId, engagementId: engagement.id, personId: engagement.person_id, trialOfferingId })
    : Promise.resolve(null);
  trialAsked.catch(() => undefined); // looked at below; if an earlier read throws first, nobody would

  // The family: everyone on the same family account, else just this person. Sisters are the
  // account's children (not the parent or an adult student enrolled on the same account).
  let familyIds = [engagement.person_id as string];
  let childIds = new Set<string>([engagement.person_id as string]);
  const accountId = (person?.account_id as string | null) ?? null;
  let familyEarlyUntil: string | null = null;
  if (accountId) {
    const [accountRead, membersRead] = await Promise.all([
      service.from("accounts").select("early_price_until").eq("id", accountId).maybeSingle(),
      service.from("account_members").select("person_id, role").eq("account_id", accountId),
    ]);
    const account = mustRead(accountRead, "the family's early price");
    const members = mustRead(membersRead, "the family");
    familyEarlyUntil = (account?.early_price_until as string | null | undefined) ?? null;
    const all = (members ?? []).map((m) => m.person_id as string);
    if (all.length > 0) familyIds = [...new Set([...all, engagement.person_id as string])];
    const children = (members ?? [])
      .filter((m) => m.role === "member" || m.role === "sibling")
      .map((m) => m.person_id as string);
    childIds = new Set(children);
  }

  const familyEngagements = mustRead(
    await service
      .from("engagements")
      .select("id, person_id, season_id, offering_id, created_at, status")
      .eq("tenant_id", tenantId)
      .in("person_id", familyIds)
      .in("status", [...ENROLLED_STATUSES, "withdrawn"]),
    "the family's enrolments",
  );
  const rows = [...(familyEngagements ?? [])];
  if (!rows.some((r) => r.id === engagement.id)) {
    rows.push({ ...engagement, status: "pending_payment" });
  }

  // Early price: when the family first enrolled (an earlier term counts too).
  const familyFirstEnrolledOn = rows
    .map((r) => studioDate(new Date(r.created_at as string)))
    .sort()[0] ?? null;

  // Sisters: each girl's first enrolment this term, in order; this girl's place in it.
  const firstThisTerm = new Map<string, string>();
  for (const r of rows) {
    if (((r.season_id as string | null) ?? seasonId) !== seasonId) continue;
    if (r.status === "withdrawn" || !childIds.has(r.person_id as string)) continue;
    const pid = r.person_id as string;
    const at = r.created_at as string;
    const seen = firstThisTerm.get(pid);
    if (!seen || at < seen) firstThisTerm.set(pid, at);
  }
  const order = [...firstThisTerm.entries()].sort((a, b) => (a[1] === b[1] ? a[0].localeCompare(b[0]) : a[1].localeCompare(b[1])));
  const sisterPosition = childIds.has(engagement.person_id as string)
    ? Math.max(1, order.findIndex(([pid]) => pid === engagement.person_id) + 1)
    : 1;

  const trial = await trialAsked;

  const price = computeTermPrice({
    rules,
    pricePerClassMinor: pricePerClass,
    earlyPricePerClassMinor: (offering?.early_price_per_class_minor as number | null | undefined) ?? null,
    minPricePerClassMinor: (offering?.min_price_per_class_minor as number | null | undefined) ?? null,
    familyEarlyUntil,
    classDates,
    familyFirstEnrolledOn,
    sisterPosition,
    trialCreditMinor: trial?.amountMinor ?? 0,
  });
  if (!price) return null;
  // The client's own price a month (a fixed special price) replaces the monthly payment.
  const own = (engagement.own_monthly_minor as number | null | undefined) ?? null;
  const ownUpfront = (engagement.own_upfront_minor as number | null | undefined) ?? null;
  return { price: withOwnMonthlyPrice(price, own, rules.round_minor, ownUpfront), trialPaymentId: trial?.paymentId ?? null };
}

/**
 * A paid trial class, not yet taken off another enrolment of the same person, and what the client
 * kept of it: a trial refunded in part comes off by what was kept, one refunded in full not at all
 * (coordinator for the owner, 31 Dec 2026). The term price never goes below 0 (termPricing).
 */
export async function paidTrial(
  service: SupabaseClient,
  input: { tenantId: string; engagementId: string; personId: string; trialOfferingId: string },
): Promise<{ paymentId: string; amountMinor: number } | null> {
  const trials = mustRead(
    await service
      .from("payments")
      .select("id, total_amount_minor, refund_amount_minor")
      .eq("tenant_id", input.tenantId)
      .eq("person_id", input.personId)
      .eq("offering_id", input.trialOfferingId)
      // Money the client kept: not a dispute, whose money may still go back.
      .in("status", ["succeeded", "partially_refunded"])
      .neq("charge_type", "refund")
      .order("paid_at", { ascending: false }),
    "paid trial classes",
  );
  const kept = (t: { total_amount_minor: unknown; refund_amount_minor: unknown }) =>
    Math.max(0, (Number(t.total_amount_minor) || 0) - (Number(t.refund_amount_minor) || 0));
  const keptTrials = (trials ?? []).filter((t) => kept(t) > 0);
  if (keptTrials.length === 0) return null;
  const others = mustRead(
    await service
      .from("engagements")
      .select("id, term_price")
      .eq("tenant_id", input.tenantId)
      .eq("person_id", input.personId)
      .neq("id", input.engagementId)
      .not("term_price", "is", null),
    "trial classes already used",
  );
  const used = new Set(
    (others ?? [])
      .map((o) => parseTermPriceSnapshot(o.term_price)?.trialPaymentId ?? null)
      .filter((id): id is string => !!id),
  );
  const trial = keptTrials.find((t) => !used.has(t.id as string));
  return trial ? { paymentId: trial.id as string, amountMinor: kept(trial) } : null;
}

/** The plan the family picked (or monthly), with the price shown, saved on the enrolment. */
export async function saveTermPlan(
  service: SupabaseClient,
  engagementId: string,
  loaded: LoadedTermPrice,
  plan: PayPlan,
): Promise<TermPriceSnapshot> {
  const snapshot: TermPriceSnapshot = { ...loaded.price, plan, trialPaymentId: loaded.trialPaymentId };
  const { error } = await service
    .from("engagements")
    .update({ pay_plan: plan, term_price: snapshot })
    .eq("id", engagementId)
    .eq("status", "pending_payment");
  // The monthly plan is made from this later: without it, no payment is started.
  if (error) throw new DatabaseFailedError("the term's price", error.message, "save");
  return snapshot;
}

/** The saved snapshot of an enrolment, if it is term-priced. */
export async function savedTermPrice(
  service: SupabaseClient,
  engagementId: string,
): Promise<TermPriceSnapshot | null> {
  const data = mustRead(
    await service.from("engagements").select("term_price").eq("id", engagementId).maybeSingle(),
    "the term's price",
  );
  return parseTermPriceSnapshot(data?.term_price);
}

/** YYYY-MM-01 of the month after `period` (YYYY-MM). */
export function monthAfter(period: string): string {
  const [y, m] = period.split("-").map(Number);
  const d = new Date(Date.UTC(y, m, 1));
  return d.toISOString().slice(0, 10);
}

/** The reason shown to the studio beside the monthly amount, e.g. "Term: 17 classes × ₪60, early price, sister 10% off". */
export function termAmountNote(t: TermPriceSnapshot): string {
  const parts = [`Term: ${t.classCount} classes × ${amountInputFromMinor(t.perClassMinor)}`];
  if (t.early) parts.push("early enrolment price");
  if (t.sisterPct > 0) parts.push(`sister ${t.sisterPct}% off`);
  if (t.atLowestPrice) parts.push("lowest price per class");
  parts.push(`${t.months.length} monthly payments`);
  return parts.join(", ");
}
