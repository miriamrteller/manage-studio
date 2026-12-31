/**
 * The months of class fees that are still open (rules: packages/shared/src/monthlyFees.ts), read
 * once for everyone who needs them: Finance › Owed to you (owed/load-owed.ts) and the monthly
 * reminders (monthly-fee-reminders.ts), so the studio and its families are always told the same.
 *
 * Any read that fails throws: a family is never told a month is open because we couldn't look.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { mustRead } from "../edge-runtime/must-read.ts";
import { readAll, readAllFor } from "../read-all.ts";
import { STUDIO_CARD_COLUMNS, studioCardFacts } from "../payments/card-offered.ts";
import { cardPaymentOffered } from "../email-dist/providerPairing.js";
import { engagementDiscountFromRow, type EngagementDiscountRow, pickMonthAmount } from "../email-dist/classCharge.js";
import {
  collectsByHand,
  leftAfterPaidAhead,
  MONTHLY_FEES_FROM,
  MONTHLY_NOTICE_TEMPLATE,
  MONTHLY_REMINDER_KEY,
  monthlyFeeKey,
  monthlyReminderDays,
  type MonthlyFeeStep,
  type MonthlyReminderDays,
  openMonths,
} from "../email-dist/monthlyFees.js";
import { studioDate } from "../email-dist/studioTime.js";

type Service = SupabaseClient;

const PLAN_COLUMNS =
  "id, person_id, offering_id, billing_account_id, discount_minor, first_discount_minor, discount_lines, " +
  "person:people(name, status), " +
  "offering:offerings!inner(name, price_minor, currency, billing_mode, season:seasons(start_date, end_date)), " +
  "billing_schedule:billing_schedules!inner(id, status, next_billing_date, last_period, last_attempt_at, attempt_count, amount_minor, billing_account_id)";

interface PlanRow extends EngagementDiscountRow {
  id: string;
  person_id: string;
  offering_id: string;
  billing_account_id: string | null;
  person: { name: string | null; status: string | null } | null;
  offering: One<{
    name: string | null;
    price_minor: number | null;
    currency: string | null;
    billing_mode: string | null;
    season: One<{ start_date: string | null; end_date: string | null }>;
  }>;
  billing_schedule: One<{
    id: string;
    status: string;
    next_billing_date: string;
    last_period: string | null;
    last_attempt_at: string | null;
    attempt_count: number;
    amount_minor: number | null;
    billing_account_id: string | null;
  }>;
}
/** The API gives a linked row by itself or in a list, by how the link is made. */
type One<T> = T | T[] | null;
const one = <T>(value: One<T>): T | null => (Array.isArray(value) ? value[0] : value) ?? null;

/** enrolment_month_balances: what a month cost and what came in for it. */
interface BalanceRow {
  engagement_id: string;
  period: string;
  due_minor: number;
  paid_minor: number;
  left_minor: number;
}

export interface OpenMonthlyFee {
  engagementId: string;
  personId: string;
  personName: string;
  /** people.status: only an active pupil is reminded. */
  personStatus: string | null;
  offeringId: string;
  className: string;
  currency: string | null;
  /** The open months, oldest first, and what each still costs. */
  months: string[];
  amounts: number[];
  /** The first of them is partly paid: its amount is what is left of it. */
  firstPartPaid: boolean;
  /** What is left of the first has a line of its own in Owed to you (a month paid in part). */
  firstHasOwnLine: boolean;
  /** Nobody is charged by themselves: the studio collects these months, so the family is reminded. */
  byHand: boolean;
}

/** Every open month of a studio's (or one client's) monthly classes on `today`. */
export async function loadOpenMonthlyFees(
  service: Service,
  input: { tenantId: string; personId?: string | null; today?: string },
): Promise<OpenMonthlyFee[]> {
  const { tenantId } = input;
  const today = input.today ?? studioDate();
  const [tenant, plans] = await Promise.all([
    service.from("tenants").select(STUDIO_CARD_COLUMNS).eq("id", tenantId).maybeSingle(),
    readAll<PlanRow>((from, to) => {
      let query = service
        .from("engagements")
        .select(PLAN_COLUMNS)
        .eq("tenant_id", tenantId)
        .eq("status", "active")
        .eq("offering.billing_mode", "recurring")
        .eq("billing_schedule.status", "active")
        // A failed card payment has its own line and its own emails.
        .eq("billing_schedule.attempt_count", 0)
        .gte("billing_schedule.next_billing_date", `${MONTHLY_FEES_FROM}-01`)
        .lte("billing_schedule.next_billing_date", today);
      if (input.personId) query = query.eq("person_id", input.personId);
      return query.order("id").range(from, to);
    }),
  ]);
  const studio = studioCardFacts(mustRead(tenant, "the studio"));
  const studioTakesCards = cardPaymentOffered(studio, { kind: "checkout" });

  const open = plans.flatMap((row) => {
    const schedule = one(row.billing_schedule);
    const offering = one(row.offering);
    if (!schedule || !offering || offering.price_minor == null) return [];
    const season = one(offering.season);
    const months = openMonths(
      {
        next_billing_date: schedule.next_billing_date,
        last_period: schedule.last_period,
        last_attempt_at: schedule.last_attempt_at,
        season_start: season?.start_date ?? null,
        season_end: season?.end_date ?? null,
      },
      today,
    );
    return months.length === 0 ? [] : [{ row, schedule, offering, months, classPriceMinor: offering.price_minor }];
  });
  if (open.length === 0) return [];

  const ids = open.map((p) => p.row.id);
  const accountOf = (p: (typeof open)[number]) => p.schedule.billing_account_id ?? p.row.billing_account_id;
  const accounts = [...new Set(open.map(accountOf).filter((id): id is string => !!id))];
  const [cards, firsts, balances, oneOffs] = await Promise.all([
    readAllFor<{ billing_account_id: string }>(studioTakesCards ? accounts : [], (some, from, to) =>
      service
        .from("payment_method_tokens")
        .select("id, billing_account_id")
        .eq("provider", studio.paymentProvider ?? "")
        .is("revoked_at", null)
        .in("billing_account_id", some)
        .order("id")
        .range(from, to)),
    readAllFor<{ engagement_id: string; provider: string; created_at: string }>(studioTakesCards ? ids : [], (some, from, to) =>
      service
        .from("payments")
        .select("id, engagement_id, provider, created_at")
        .eq("tenant_id", tenantId)
        .eq("charge_type", "initial")
        .in("status", ["succeeded", "partially_refunded", "refunded"])
        .in("engagement_id", some)
        .order("id")
        .range(from, to)),
    readAllFor<BalanceRow>(ids, (some, from, to) =>
      service
        .from("enrolment_month_balances")
        .select("engagement_id, period, due_minor, paid_minor, left_minor")
        .eq("tenant_id", tenantId)
        .in("engagement_id", some)
        .order("engagement_id")
        .order("period")
        .range(from, to)),
    readAllFor<{ billing_schedule_id: string; period: string; amount_minor: number; note: string | null }>(open.map((p) => p.schedule.id), (some, from, to) =>
      service
        .from("billing_month_adjustments")
        .select("id, billing_schedule_id, period, amount_minor, note")
        .eq("kind", "one_off")
        .in("billing_schedule_id", some)
        .order("id")
        .range(from, to)),
  ]);
  const accountsWithCard = new Set(cards.map((c) => c.billing_account_id));
  const firstProvider = new Map<string, string>();
  for (const p of [...firsts].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) {
    if (!firstProvider.has(p.engagement_id)) firstProvider.set(p.engagement_id, p.provider);
  }

  return open.flatMap((p) => {
    const paidIn = balances.filter((b) => b.engagement_id === p.row.id);
    const part = paidIn.find((b) => b.period === p.months[0]);
    // The same amounts as everywhere else (month-amount.ts), read once for everybody.
    const costs = p.months.map((period) =>
      pickMonthAmount({
        classPriceMinor: p.classPriceMinor,
        studentAmountMinor: p.schedule.amount_minor,
        oneOff: oneOffs.find((o) => o.billing_schedule_id === p.schedule.id && o.period === period) ?? null,
        classDiscountMinor: engagementDiscountFromRow(p.row).discountMinor,
      }).amountMinor
    );
    // Several months paid at once are kept on one of them: what is above its cost pays the next.
    const paidAhead = paidIn.reduce((sum, b) => sum + Math.max(0, b.paid_minor - b.due_minor), 0);
    const left = leftAfterPaidAhead(p.months, part ? [part.left_minor, ...costs.slice(1)] : costs, paidAhead);
    if (left.length === 0) return [];
    const first = p.months.indexOf(left[0].month);
    const account = accountOf(p);
    return [{
      engagementId: p.row.id,
      personId: p.row.person_id,
      personName: p.row.person?.name ?? "",
      personStatus: p.row.person?.status ?? null,
      offeringId: p.row.offering_id,
      className: p.offering.name?.trim() ?? "",
      currency: p.offering.currency,
      months: left.map((m) => m.month),
      amounts: left.map((m) => m.left),
      firstPartPaid: (first === 0 && !!part) || left[0].left < costs[first],
      firstHasOwnLine: first === 0 && !!part,
      byHand: collectsByHand({
        studioTakesCards,
        hasSavedCard: !!account && accountsWithCard.has(account),
        firstPaymentByHand: firstProvider.get(p.row.id) === "manual",
      }),
    }];
  });
}

export interface Recipient {
  email: string;
  name: string;
  personId: string;
}
interface PersonRow {
  id: string;
  email: string | null;
  name: string | null;
  account_id: string | null;
  user_profile_id: string | null;
}

/**
 * Who each pupil's reminder goes to: their own email, else the family's main contact (the same as
 * resolveEnrolmentNotificationRecipient, read in one go for a whole list). Left out: nobody with an
 * address, and anyone who turned email off.
 */
export async function monthlyFeeRecipients(
  service: Service,
  tenantId: string,
  personIds: readonly string[],
): Promise<Map<string, Recipient>> {
  const people = (ids: string[]) =>
    readAllFor<PersonRow>([...new Set(ids)], (some, from, to) =>
      service.from("people").select("id, email, name, account_id, user_profile_id").eq("tenant_id", tenantId).in("id", some).order("id").range(from, to));
  const given = (rows: Array<string | null>) => [...new Set(rows.filter((v): v is string => !!v))];
  const emailsOf = async (rows: PersonRow[]): Promise<(p: PersonRow | undefined) => string | null> => {
    const profiles = await readAllFor<{ id: string; email: string | null }>(
      given(rows.map((p) => (p.email?.trim() ? null : p.user_profile_id))),
      (some, from, to) => service.from("user_profiles").select("id, email").in("id", some).order("id").range(from, to),
    );
    return (p) =>
      (p?.email?.trim() || profiles.find((u) => u.id === p?.user_profile_id)?.email?.trim() || "").toLowerCase() || null;
  };

  const pupils = await people([...personIds]);
  const pupilEmail = await emailsOf(pupils);
  const holders = await readAllFor<{ person_id: string | null; account_id: string }>(
    given(pupils.map((p) => (pupilEmail(p) ? null : p.account_id))),
    (some, from, to) =>
      service.from("account_members").select("id, person_id, account_id").eq("tenant_id", tenantId)
        .eq("role", "account_holder").in("account_id", some).order("id").range(from, to),
  );
  const contacts = await people(given(holders.map((h) => h.person_id)));
  const contactEmail = await emailsOf(contacts);

  const found = new Map<string, Recipient>();
  for (const pupil of pupils) {
    const own = pupilEmail(pupil);
    const holder = own ? undefined : contacts.find((c) => c.id === holders.find((h) => h.account_id === pupil.account_id && h.person_id)?.person_id);
    const email = own ?? contactEmail(holder);
    if (email) found.set(pupil.id, { email, name: (own ? pupil : holder)?.name ?? pupil.name ?? "", personId: own ? pupil.id : holder!.id });
  }
  // Someone can have more than one saved choice: one "no" is enough.
  const choices = await readAllFor<{ person_id: string; email_opted_in: boolean | null }>(
    given([...found.values()].map((r) => r.personId)),
    (some, from, to) =>
      service.from("contact_preferences").select("id, person_id, email_opted_in").eq("tenant_id", tenantId).in("person_id", some).order("id").range(from, to),
  );
  const saidNo = new Set(choices.filter((c) => c.email_opted_in === false).map((c) => c.person_id));
  for (const [pupil, to] of found) if (saidNo.has(to.personId)) found.delete(pupil);
  return found;
}

/** The studio's switch and days for the reminders. */
export async function monthlyReminderSetting(
  service: Service,
  tenantId: string,
): Promise<{ on: boolean; days: MonthlyReminderDays }> {
  const row = mustRead(
    await service
      .from("tenant_automatic_emails")
      .select("enabled, month_days")
      .eq("tenant_id", tenantId)
      .eq("email_key", MONTHLY_REMINDER_KEY)
      .maybeSingle(),
    "the reminder setting",
  );
  return { on: row?.enabled !== false, days: monthlyReminderDays(row?.month_days) };
}

/** What went out this month: the day each step went to each subject (the studio's email by "studio"). */
export async function monthlyFeesSent(
  service: Service,
  tenantId: string,
  month: string,
): Promise<(subject: string, step: MonthlyFeeStep) => string | null> {
  const rows = await readAll<{ variables: { dunning_key?: string } | null; created_at: string; sent_at: string | null; status: string }>((from, to) =>
    service
      .from("notification_log")
      .select("id, variables, created_at, sent_at, status")
      .eq("tenant_id", tenantId)
      .in("template_name", ["payment_reminder", MONTHLY_NOTICE_TEMPLATE])
      .contains("variables", { monthly_fee_month: month })
      .order("id")
      .range(from, to)
  );
  const dayOf = new Map<string, string>();
  for (const row of rows) {
    const key = row.variables?.dunning_key;
    if (!key || row.status === "failed") continue;
    const day = studioDate(new Date(row.sent_at ?? row.created_at));
    const before = dayOf.get(key);
    if (!before || day < before) dayOf.set(key, day);
  }
  return (subject, step) => {
    if (step !== "notice") return dayOf.get(monthlyFeeKey(subject, month, step)) ?? null;
    // One notice for each of the studio's admins: the first of them counts.
    const prefix = monthlyFeeKey("studio", month, "notice");
    return [...dayOf].filter(([key]) => key.startsWith(prefix)).map(([, day]) => day).sort()[0] ?? null;
  };
}
