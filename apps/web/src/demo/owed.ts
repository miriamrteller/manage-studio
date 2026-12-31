/**
 * functions/owed in the browser: what clients owe, by the shared rules
 * (packages/shared owed.ts and classCharge.ts) the Edge Function uses.
 */
import { owedItemsFrom, type OwedEngagementRow, type OwedMonthsRow, type OwedRequestRow } from '@shared/owed';
import { dueMonth, engagementDiscountFromRow, pickMonthAmount, savedEnrolmentFirstPayment } from '@shared/classCharge';
import { DemoRpcError, type DemoContext, type FunctionHandler, type Row } from './fakeSupabase';
import { currencyOf } from '@shared/currency';
import { cardPaymentOffered } from '@shared/providerPairing';
import { collectsByHand, firstClassMonth, openMonths } from '@shared/monthlyFees';
import { studioDate } from '@shared/studioTime';

function rows(ctx: DemoContext, table: string): Row[] {
  return ctx.db[table] ?? (ctx.db[table] = []);
}

function byId(ctx: DemoContext, table: string, id: unknown): Row | undefined {
  return rows(ctx, table).find((row) => row.id === id);
}

/** The studio, and for a client (not an admin) the people they may see: as the Edge Function. */
function caller(ctx: DemoContext): { tenantId: string; mine: Set<string> | null } {
  const profile = byId(ctx, 'user_profiles', ctx.user?.id);
  if (!profile?.tenant_id) throw new DemoRpcError('No studio');
  const tenantId = profile.tenant_id as string;
  const roles = (profile.role as string[] | undefined) ?? [];
  if (roles.includes('tenant_admin')) return { tenantId, mine: null };
  const accounts = new Set(
    rows(ctx, 'account_members')
      .filter((m) => m.tenant_id === tenantId && m.user_profile_id === ctx.user?.id)
      .map((m) => m.account_id as string),
  );
  const mine = new Set(
    rows(ctx, 'people')
      .filter((p) => p.tenant_id === tenantId && (p.user_profile_id === ctx.user?.id || accounts.has(p.account_id as string)))
      .map((p) => p.id as string),
  );
  return { tenantId, mine };
}

function owedByEngagement(ctx: DemoContext, engagement: Row, hasRequest: boolean): number {
  const classPriceMinor = byId(ctx, 'offerings', engagement.offering_id)?.price_minor as number | null | undefined;
  if (classPriceMinor == null) return 0;
  if (engagement.status === 'pending_payment') {
    return hasRequest ? 0 : savedEnrolmentFirstPayment(engagement, classPriceMinor).amountMinor;
  }
  const schedule = rows(ctx, 'billing_schedules').find((s) => s.engagement_id === engagement.id);
  if (!schedule) return 0;
  return monthCost(ctx, engagement, schedule, classPriceMinor, dueMonth(schedule.next_billing_date as string));
}

function monthCost(ctx: DemoContext, engagement: Row, schedule: Row, classPriceMinor: number, period: string): number {
  const oneOff = rows(ctx, 'billing_month_adjustments').find(
    (a) => a.billing_schedule_id === schedule.id && a.period === period && a.kind === 'one_off',
  );
  return pickMonthAmount({
    classPriceMinor,
    studentAmountMinor: (schedule.amount_minor as number | null) ?? null,
    studentNote: (schedule.amount_note as string | null) ?? null,
    oneOff: oneOff ? { amount_minor: oneOff.amount_minor as number, note: (oneOff.note as string | null) ?? null } : null,
    classDiscountMinor: engagementDiscountFromRow(engagement).discountMinor,
  }).amountMinor;
}

/** Months of class fees still open, by the shared rules load-open-months.ts uses (no email goes from an example). */
function openMonthRows(ctx: DemoContext, engagements: Row[], tenant: Row | undefined): OwedMonthsRow[] {
  const today = studioDate();
  const provider = (tenant?.payment_provider as string | null) ?? null;
  const studioTakesCards = cardPaymentOffered({ paymentProvider: provider, takesCards: tenant?.takes_cards !== false }, { kind: 'checkout' });
  return engagements.flatMap((e) => {
    const schedule = rows(ctx, 'billing_schedules').find((s) => s.engagement_id === e.id);
    const offering = byId(ctx, 'offerings', e.offering_id);
    if (e.status !== 'active' || schedule?.status !== 'active' || Number(schedule.attempt_count ?? 0) > 0) return [];
    if (offering?.billing_mode !== 'recurring' || offering.price_minor == null) return [];
    const season = byId(ctx, 'seasons', offering.season_id);
    const months = openMonths(
      {
        next_billing_date: schedule.next_billing_date as string,
        last_period: (schedule.last_period as string | null) ?? null,
        terms: season
          ? [{ from: firstClassMonth(season.start_date as string, offering.day_of_week as number | null), to: (season.end_date as string | null)?.slice(0, 7) ?? null }]
          : [],
      },
      today,
    );
    const account = schedule.billing_account_id ?? e.billing_account_id;
    const byHand = collectsByHand({
      studioTakesCards,
      hasSavedCard: rows(ctx, 'payment_method_tokens').some((c) => c.billing_account_id === account && !c.revoked_at),
      firstPaymentByHand: rows(ctx, 'payments').find((p) => p.engagement_id === e.id && p.charge_type === 'initial')?.provider === 'manual',
    });
    if (months.length === 0 || (!byHand && months[0] >= today.slice(0, 7))) return [];
    return [{
      engagement_id: e.id as string,
      person_id: e.person_id as string,
      person_name: (byId(ctx, 'people', e.person_id)?.name as string | null) ?? '',
      class_name: (offering.name as string | null) ?? '',
      currency: (offering.currency as string | null) ?? null,
      months,
      amounts: months.map((period) => monthCost(ctx, e, schedule, offering.price_minor as number, period)),
      reminded_on: null,
      remind_on: null,
    }];
  });
}

const owed: FunctionHandler = (body, ctx) => {
  const { tenantId, mine } = caller(ctx);
  const personId = (body.person_id as string | null | undefined) ?? null;
  if (personId && mine && !mine.has(personId)) throw new DemoRpcError('Not your family');
  const forClient = (row: Row) =>
    (!personId || row.person_id === personId) && (!mine || mine.has(row.person_id as string));
  const personName = (id: unknown) => ({ name: (byId(ctx, 'people', id)?.name as string | null) ?? null });
  const offeringOf = (row: Row) => byId(ctx, 'offerings', row.offering_id);

  const requestRows = rows(ctx, 'job_payment_requests').filter((r) => r.tenant_id === tenantId);
  const requests: OwedRequestRow[] = requestRows.flatMap((r) => {
    const engagement = byId(ctx, 'engagements', r.engagement_id);
    if (!engagement || !forClient(engagement)) return [];
    return [{
      ...(r as unknown as OwedRequestRow),
      engagement: {
        id: engagement.id as string,
        person_id: engagement.person_id as string,
        person: personName(engagement.person_id),
        offering: { name: (offeringOf(engagement)?.name as string | null) ?? null },
      },
    }];
  });

  const engagementsWithRequests = new Set(requestRows.map((r) => r.engagement_id as string));
  const proofRows = rows(ctx, 'client_payment_proofs').filter((p) => p.proof_sent_at != null);
  const engagements: OwedEngagementRow[] = rows(ctx, 'engagements')
    .filter((e) => e.tenant_id === tenantId && forClient(e))
    .map((e) => ({ e, schedule: rows(ctx, 'billing_schedules').find((s) => s.engagement_id === e.id) }))
    // A failed monthly payment: its schedule has a failed attempt (the same rule as load-owed).
    .filter(({ e, schedule }) => e.status === 'pending_payment' || (e.status === 'active' && Number(schedule?.attempt_count ?? 0) > 0))
    .map(({ e, schedule }) => {
      const offering = offeringOf(e);
      return {
        id: e.id as string,
        person_id: e.person_id as string,
        status: e.status as string,
        billing_status: (e.billing_status as string | null) ?? null,
        created_at: e.created_at as string,
        updated_at: (e.updated_at as string | null) ?? null,
        person: personName(e.person_id),
        offering: offering ? { name: offering.name as string, currency: (offering.currency as string | null) ?? null } : null,
        failing: e.status === 'active' && Number(schedule?.attempt_count ?? 0) > 0,
        first_failed_at: (schedule?.first_failed_at as string | null) ?? null,
        owed_minor: owedByEngagement(ctx, e, engagementsWithRequests.has(e.id as string)),
      };
    });

  const items = owedItemsFrom({
    requests,
    engagements,
    engagementsWithRequests,
    photoOrderRequests: new Set(rows(ctx, 'job_photo_orders').map((o) => o.job_payment_request_id as string)),
    proofs: new Set(proofRows.flatMap((p) => [p.payment_request_id, p.engagement_id].filter(Boolean) as string[])),
    defaultCurrency: currencyOf(byId(ctx, 'tenants', tenantId)?.currency),
    openMonths: mine ? [] : openMonthRows(ctx, rows(ctx, 'engagements').filter((e) => e.tenant_id === tenantId && forClient(e)), byId(ctx, 'tenants', tenantId)),
  });
  return { items };
};

export const owedFunctions: Record<string, FunctionHandler> = { owed };
