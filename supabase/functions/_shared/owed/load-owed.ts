import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import {
  owedItemsFrom,
  type OwedBalanceRow,
  type OwedEngagementRow,
  type OwedItem,
  type OwedRequestRow,
} from "../email-dist/owed.js";
import {
  FIRST_PAYMENT_COLUMNS,
  loadEnrolmentFirstPayment,
  type FirstPaymentRow,
} from "../payments/enrolment-first-payment.ts";
import { dueMonth } from "../email-dist/classCharge.js";
import { resolveMonthAmount } from "../payments/month-amount.ts";
import { loadOpenMonthRows } from "./load-open-months.ts";
import { COLLECTABLE_JOB_PAYMENT_STATUSES } from "../email-dist/jobPaymentRequestState.js";

const REQUEST_COLUMNS =
  "id, label, amount_minor, currency, status, due_date, sent_at, created_at, public_token, class_card_id, shop_order_id, rest_of_request_id, " +
  "engagement:engagements!inner(id, person_id, person:people(name), offering:offerings(name, offering_type))";

const ENGAGEMENT_COLUMNS =
  `id, person_id, status, billing_status, created_at, updated_at, ${FIRST_PAYMENT_COLUMNS}, ` +
  "person:people(name), offering:offerings(name, price_minor, currency), " +
  "billing_schedule:billing_schedules(id, attempt_count, first_failed_at, next_billing_date)";

/**
 * Failed monthly payments: the billing schedule holds the failing state (attempt_count > 0 after a
 * failed charge, 0 again once paid). Bug 24 Dec 2026: this used engagements.billing_status
 * 'past_due', which nothing sets, so failed monthly payments never showed in Owed to you.
 */
const FAILED_ENGAGEMENT_COLUMNS = ENGAGEMENT_COLUMNS.replace(
  "billing_schedule:billing_schedules(",
  "billing_schedule:billing_schedules!inner(",
);

/** Months paid in parts, with something still to pay (owner, 17 Dec 2026). */
const BALANCE_COLUMNS =
  "engagement_id, period, due_minor, paid_minor, left_minor, first_paid_at, " +
  "engagement:engagements!inner(id, person_id, status, person:people(name), offering:offerings(name, currency))";

/** Ids in chunks, so a long list never makes a URL too long. */
const CHUNK = 150;

interface EngagementRow
  extends Omit<OwedEngagementRow, "failing" | "first_failed_at" | "owed_minor" | "offering">, FirstPaymentRow {
  offering: { name: string | null; price_minor: number | null; currency: string | null } | null;
  billing_schedule: ScheduleRow | ScheduleRow[] | null;
}

interface ScheduleRow {
  id: string;
  attempt_count: number;
  first_failed_at: string | null;
  next_billing_date: string;
}

function scheduleOf(row: EngagementRow): ScheduleRow | null {
  const schedule = row.billing_schedule;
  return (Array.isArray(schedule) ? schedule[0] : schedule) ?? null;
}

/** The monthly payment has failed and is not paid yet (the schedule's own state). */
function isFailing(row: EngagementRow): boolean {
  return (scheduleOf(row)?.attempt_count ?? 0) > 0;
}

function chunks<T>(list: T[]): T[][] {
  return Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));
}

async function idsIn(
  service: SupabaseClient,
  table: string,
  column: string,
  ids: string[],
  onlyProofsSent = false,
): Promise<Set<string>> {
  const found = new Set<string>();
  await Promise.all(
    chunks(ids).map(async (chunk) => {
      let query = service.from(table).select(column).in(column, chunk);
      if (onlyProofsSent) query = query.not("proof_sent_at", "is", null);
      const { data, error } = await query;
      if (error) throw error;
      for (const row of (data ?? []) as unknown as Record<string, string | null>[]) {
        const id = row[column];
        if (id) found.add(id);
      }
    }),
  );
  return found;
}

/**
 * What one enrolment owes now, by the rules checkout and monthly billing charge with.
 * A waiting place that already has a payment request owes through the request instead.
 */
async function owedByEngagement(service: SupabaseClient, row: EngagementRow): Promise<number> {
  const classPriceMinor = row.offering?.price_minor;
  if (classPriceMinor == null) return 0;
  if (row.status === "pending_payment") {
    return (await loadEnrolmentFirstPayment(service, row.id, classPriceMinor, row)).amountMinor;
  }
  const schedule = scheduleOf(row);
  if (!schedule || !isFailing(row)) return 0;
  const period = dueMonth(schedule.next_billing_date);
  return (await resolveMonthAmount(service, { scheduleId: schedule.id, period, classPriceMinor, discountRow: row })).amountMinor;
}

export async function loadOwedItems(
  service: SupabaseClient,
  input: { tenantId: string; currency: string; personId: string | null },
): Promise<OwedItem[]> {
  let requestQuery = service
    .from("job_payment_requests")
    .select(REQUEST_COLUMNS)
    .eq("tenant_id", input.tenantId)
    .in("status", COLLECTABLE_JOB_PAYMENT_STATUSES);

  let waitingQuery = service
    .from("engagements")
    .select(ENGAGEMENT_COLUMNS)
    .eq("status", "pending_payment")
    .eq("tenant_id", input.tenantId);
  let failedQuery = service
    .from("engagements")
    .select(FAILED_ENGAGEMENT_COLUMNS)
    .eq("status", "active")
    .gt("billing_schedule.attempt_count", 0)
    .eq("tenant_id", input.tenantId);
  let balanceQuery = service
    .from("enrolment_month_balances")
    .select(BALANCE_COLUMNS)
    .eq("tenant_id", input.tenantId)
    .gt("left_minor", 0);
  if (input.personId) {
    balanceQuery = balanceQuery.eq("engagement.person_id", input.personId);
    requestQuery = requestQuery.eq("engagement.person_id", input.personId);
    waitingQuery = waitingQuery.eq("person_id", input.personId);
    failedQuery = failedQuery.eq("person_id", input.personId);
  }

  const openMonthsAsked = loadOpenMonthRows(service, input);
  const [requestsResult, waitingResult, failedResult, balancesResult] = await Promise.all([
    requestQuery,
    waitingQuery,
    failedQuery,
    balanceQuery,
  ]);
  for (const result of [requestsResult, waitingResult, failedResult, balancesResult]) {
    if (result.error) throw result.error;
  }
  const balances = (balancesResult.data ?? []) as unknown as OwedBalanceRow[];
  const requests = (requestsResult.data ?? []) as unknown as OwedRequestRow[];
  const engagementRows = [...(waitingResult.data ?? []), ...(failedResult.data ?? [])] as unknown as EngagementRow[];

  const requestIds = requests.map((r) => r.id);
  const pendingIds = engagementRows.filter((e) => e.status === "pending_payment").map((e) => e.id);
  // Everything that needs the lists is asked at once: each wait for the database is a full trip there
  // and back, and one after another they were most of the time this took (29 Dec 2026).
  const [engagementsWithRequests, photoOrderRequests, requestProofs, engagementProofs, owedMinor, openMonths] = await Promise.all([
    idsIn(service, "job_payment_requests", "engagement_id", pendingIds),
    idsIn(service, "job_photo_orders", "job_payment_request_id", requestIds),
    idsIn(service, "client_payment_proofs", "payment_request_id", requestIds, true),
    idsIn(service, "client_payment_proofs", "engagement_id", pendingIds, true),
    Promise.all(engagementRows.map((row) => owedByEngagement(service, row))),
    openMonthsAsked,
  ]);

  const engagements: OwedEngagementRow[] = engagementRows.map((row, i) => ({
    ...row,
    failing: row.status === "active" && isFailing(row),
    first_failed_at: scheduleOf(row)?.first_failed_at ?? null,
    owed_minor: row.status === "pending_payment" && engagementsWithRequests.has(row.id) ? 0 : owedMinor[i],
  }));

  return owedItemsFrom({
    requests,
    engagements,
    engagementsWithRequests,
    photoOrderRequests,
    proofs: new Set([...requestProofs, ...engagementProofs]),
    defaultCurrency: input.currency,
    balances: balances.map((b) => {
      const part = openMonths.parts.find((p) => p.engagementId === b.engagement_id && p.period === b.period);
      return part ? { ...b, left_minor: part.leftMinor } : b;
    }),
    openMonths: openMonths.rows,
  });
}
