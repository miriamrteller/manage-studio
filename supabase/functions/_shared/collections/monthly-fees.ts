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
import { dueMonth, engagementDiscountFromRow, type EngagementDiscountRow, pickMonthAmount } from "../email-dist/classCharge.js";
import {
  collectsByHand,
  leftAfterPaidAhead,
  firstClassMonth,
  firstMonthPaidBefore,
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
  "person:people(name, status), season:seasons(start_date, end_date), " +
  "offering:offerings!inner(name, price_minor, currency, billing_mode, day_of_week, season:seasons(start_date, end_date)), " +
  "billing_schedule:billing_schedules!inner(id, status, next_billing_date, last_period, attempt_count, amount_minor, billing_account_id, created_at)";

interface PlanRow extends EngagementDiscountRow {
  id: string;
  person_id: string;
  offering_id: string;
  billing_account_id: string | null;
  person: { name: string | null; status: string | null } | null;
  /** The term they joined (the class can be in another one by now). */
  season: One<Season>;
  offering: One<{
    name: string | null;
    price_minor: number | null;
    currency: string | null;
    billing_mode: string | null;
    day_of_week: number | null;
    season: One<Season>;
  }>;
  billing_schedule: One<{
    id: string;
    status: string;
    next_billing_date: string;
    last_period: string | null;
    attempt_count: number;
    amount_minor: number | null;
    billing_account_id: string | null;
    created_at: string;
  }>;
}
type Season = { start_date: string | null; end_date: string | null };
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
  /** The month the plan stands on, when it is paid in part: its own line in Owed to you, with what is left. */
  part: { period: string; leftMinor: number } | null;
  /** The month the plan stands on: the one a card page made now would charge. */
  planMonth: string;
  /** Nobody is charged by themselves: the studio collects these months, so the family is reminded. */
  byHand: boolean;
}

interface FirstPayment {
  engagement_id: string;
  provider: string;
  created_at: string;
  paid_at: string | null;
  paid_for_period: string | null;
}

/**
 * Every open month of a studio's (or one client's) monthly classes on `today`. Money that came in is
 * counted whatever month it is written under, so nobody is asked for what they have paid.
 */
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
        .lte("billing_schedule.next_billing_date", today);
      if (input.personId) query = query.eq("person_id", input.personId);
      return query.order("id").range(from, to);
    }),
  ]);
  const studio = studioCardFacts(mustRead(tenant, "the studio"));
  const studioTakesCards = cardPaymentOffered(studio, { kind: "checkout" });

  const active = plans.flatMap((row) => {
    const schedule = one(row.billing_schedule);
    const offering = one(row.offering);
    if (!schedule || !offering || offering.price_minor == null) return [];
    const joined = one(row.season);
    const joinedFrom = joined?.start_date ? firstClassMonth(joined.start_date, offering.day_of_week) : null;
    // Nothing of it can be open: it stands on an older month, and its classes began before that too.
    if (dueMonth(schedule.next_billing_date) < MONTHLY_FEES_FROM && (joinedFrom ?? "") < MONTHLY_FEES_FROM) return [];
    const now = one(offering.season);
    const terms = now?.start_date
      ? [
        { from: firstClassMonth(now.start_date, offering.day_of_week), to: now.end_date?.slice(0, 7) ?? null },
        ...(joinedFrom ? [{ from: joinedFrom, to: joined?.end_date?.slice(0, 7) ?? null }] : []),
      ]
      : [];
    return [{ row, schedule, offering, joinedFrom, terms, classPriceMinor: offering.price_minor }];
  });
  if (active.length === 0) return [];

  const ids = active.map((p) => p.row.id);
  const accountOf = (p: (typeof active)[number]) => p.schedule.billing_account_id ?? p.row.billing_account_id;
  const accounts = [...new Set(active.map(accountOf).filter((id): id is string => !!id))];
  const [cards, firsts, balances, oneOffs, refunds] = await Promise.all([
    readAllFor<{ billing_account_id: string }>(studioTakesCards ? accounts : [], (some, from, to) =>
      service
        .from("payment_method_tokens")
        .select("id, billing_account_id")
        .eq("provider", studio.paymentProvider ?? "")
        .is("revoked_at", null)
        .in("billing_account_id", some)
        .order("id")
        .range(from, to)),
    readAllFor<FirstPayment>(ids, (some, from, to) =>
      service
        .from("payments")
        .select("id, engagement_id, provider, created_at, paid_at, paid_for_period")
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
    readAllFor<{ billing_schedule_id: string; period: string; amount_minor: number; note: string | null }>(active.map((p) => p.schedule.id), (some, from, to) =>
      service
        .from("billing_month_adjustments")
        .select("id, billing_schedule_id, period, amount_minor, note")
        .eq("kind", "one_off")
        .in("billing_schedule_id", some)
        .order("id")
        .range(from, to)),
    readAllFor<{ engagement_id: string; paid_for_period: string | null; refund_amount_minor: number | null }>(ids, (some, from, to) =>
      service
        .from("payments")
        .select("id, engagement_id, paid_for_period, refund_amount_minor")
        .eq("tenant_id", tenantId)
        .gt("refund_amount_minor", 0)
        .in("engagement_id", some)
        .order("id")
        .range(from, to)),
  ]);
  const accountsWithCard = new Set(cards.map((c) => c.billing_account_id));
  const firstPayment = new Map<string, FirstPayment>();
  for (const p of [...firsts].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) {
    if (!firstPayment.has(p.engagement_id)) firstPayment.set(p.engagement_id, p);
  }
  // The month's balance counts a refunded payment as paid (the month isn't asked for again), so
  // money given back is taken off before anything counts as paid ahead.
  const kept = (b: BalanceRow) =>
    b.paid_minor -
    refunds.filter((r) => r.engagement_id === b.engagement_id && r.paid_for_period === b.period)
      .reduce((sum, r) => sum + Number(r.refund_amount_minor ?? 0), 0);

  return active.flatMap((p) => {
    const paidIn = balances.filter((b) => b.engagement_id === p.row.id);
    const first = firstPayment.get(p.row.id);
    // An older plan of someone who paid before the classes started: their first month is paid, and
    // what was recorded since is kept on the months before it.
    const early = firstMonthPaidBefore({
      planCreatedAt: p.schedule.created_at,
      firstPaidMonth: first ? first.paid_for_period ?? studioDate(new Date(first.paid_at ?? first.created_at)).slice(0, 7) : null,
      firstClassMonth: p.joinedFrom,
    })
      ? p.joinedFrom
      : null;
    const planMonth = dueMonth(p.schedule.next_billing_date);
    const months = openMonths(
      {
        next_billing_date: early && early > planMonth ? `${early}-01` : p.schedule.next_billing_date,
        last_period: p.schedule.last_period,
        terms: p.terms,
      },
      today,
    );
    if (months.length === 0) return [];
    // The same amounts as everywhere else (month-amount.ts), read once for everybody.
    const costOf = (oneOff: { amount_minor: number; note: string | null } | null) =>
      pickMonthAmount({
        classPriceMinor: p.classPriceMinor,
        studentAmountMinor: p.schedule.amount_minor,
        oneOff,
        classDiscountMinor: engagementDiscountFromRow(p.row).discountMinor,
      }).amountMinor;
    const costs = months.map((period) =>
      costOf(oneOffs.find((o) => o.billing_schedule_id === p.schedule.id && o.period === period) ?? null)
    );
    const part = paidIn.find((b) => b.period === months[0] && b.period === planMonth) ?? null;
    // Several months paid at once are kept on one of them: what is above its cost pays the next.
    const paidAhead = paidIn.reduce(
      (sum, b) => sum + Math.max(0, early && b.period < early ? (b.period === first?.paid_for_period ? 0 : kept(b)) : kept(b) - b.due_minor),
      early ? costOf(null) : 0,
    );
    const left = leftAfterPaidAhead(months, part ? [part.left_minor, ...costs.slice(1)] : costs, paidAhead);
    const partLeft = part && part.left_minor > 0 ? { period: part.period, leftMinor: left.find((m) => m.month === part.period)?.left ?? 0 } : null;
    if (left.length === 0 && !partLeft) return [];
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
      planMonth,
      firstPartPaid: left.length > 0 && ((left[0].month === months[0] && !!part) || left[0].left < costs[months.indexOf(left[0].month)]),
      part: partLeft,
      byHand: collectsByHand({
        studioTakesCards,
        hasSavedCard: !!account && accountsWithCard.has(account),
        firstPaymentByHand: first?.provider === "manual",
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
