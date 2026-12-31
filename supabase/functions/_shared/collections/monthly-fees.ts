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
import { resolveMonthAmount } from "../payments/month-amount.ts";
import { STUDIO_CARD_COLUMNS, studioCardFacts } from "../payments/card-offered.ts";
import { resolveEnrolmentNotificationRecipient } from "../enrolment-recipient.ts";
import { cardPaymentOffered } from "../email-dist/providerPairing.js";
import type { EngagementDiscountRow } from "../email-dist/classCharge.js";
import {
  collectsByHand,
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
  "billing_schedule:billing_schedules!inner(id, status, next_billing_date, last_period, attempt_count, billing_account_id)";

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
    attempt_count: number;
    billing_account_id: string | null;
  }>;
}
/** The API gives a linked row by itself or in a list, by how the link is made. */
type One<T> = T | T[] | null;
const one = <T>(value: One<T>): T | null => (Array.isArray(value) ? value[0] : value) ?? null;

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
  const [cards, firsts, parts, amounts] = await Promise.all([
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
    readAllFor<{ engagement_id: string; period: string; left_minor: number }>(ids, (some, from, to) =>
      service
        .from("enrolment_month_balances")
        .select("engagement_id, period, left_minor")
        .eq("tenant_id", tenantId)
        .in("engagement_id", some)
        .order("engagement_id")
        .order("period")
        .range(from, to)),
    Promise.all(open.map((p) =>
      Promise.all(p.months.map(async (period) =>
        (await resolveMonthAmount(service, { scheduleId: p.schedule.id, period, classPriceMinor: p.classPriceMinor, discountRow: p.row })).amountMinor
      ))
    )),
  ]);
  const accountsWithCard = new Set(cards.map((c) => c.billing_account_id));
  const firstProvider = new Map<string, string>();
  for (const p of [...firsts].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) {
    if (!firstProvider.has(p.engagement_id)) firstProvider.set(p.engagement_id, p.provider);
  }

  return open.map((p, i) => {
    const part = parts.find((b) => b.engagement_id === p.row.id && b.period === p.months[0]);
    const account = accountOf(p);
    return {
      engagementId: p.row.id,
      personId: p.row.person_id,
      personName: p.row.person?.name ?? "",
      personStatus: p.row.person?.status ?? null,
      offeringId: p.row.offering_id,
      className: p.offering.name?.trim() ?? "",
      currency: p.offering.currency,
      months: p.months,
      amounts: part ? [part.left_minor, ...amounts[i].slice(1)] : amounts[i],
      firstPartPaid: !!part,
      byHand: collectsByHand({
        studioTakesCards,
        hasSavedCard: !!account && accountsWithCard.has(account),
        firstPaymentByHand: firstProvider.get(p.row.id) === "manual",
      }),
    };
  });
}

/** Who a family's reminder goes to; null when there is no address, or they turned email off. */
export async function monthlyFeeRecipient(
  service: Service,
  tenantId: string,
  personId: string,
): Promise<{ email: string; name: string; personId: string } | null> {
  const recipient = await resolveEnrolmentNotificationRecipient(service, tenantId, personId);
  if (!recipient) return null;
  const prefs = mustRead(
    await service
      .from("contact_preferences")
      .select("email_opted_in")
      .eq("tenant_id", tenantId)
      .eq("person_id", recipient.personId)
      .maybeSingle(),
    "their email choice",
  );
  return prefs?.email_opted_in === false ? null : recipient;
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
  const rows = await readAll<{ variables: { dunning_key?: string } | null; created_at: string; status: string }>((from, to) =>
    service
      .from("notification_log")
      .select("id, variables, created_at, status")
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
    const day = studioDate(new Date(row.created_at));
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
