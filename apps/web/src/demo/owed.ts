/**
 * functions/owed in the browser: what clients owe, by the shared rules
 * (packages/shared owed.ts and classCharge.ts) the Edge Function uses.
 */
import { owedItemsFrom, type OwedEngagementRow, type OwedRequestRow } from '@shared/owed';
import { dueMonth, engagementDiscountFromRow, pickMonthAmount, savedEnrolmentFirstPayment } from '@shared/classCharge';
import { DemoRpcError, type DemoContext, type FunctionHandler, type Row } from './fakeSupabase';
import { currencyOf } from '@shared/currency';

function rows(ctx: DemoContext, table: string): Row[] {
  return ctx.db[table] ?? (ctx.db[table] = []);
}

function byId(ctx: DemoContext, table: string, id: unknown): Row | undefined {
  return rows(ctx, table).find((row) => row.id === id);
}

function adminTenant(ctx: DemoContext): string {
  const profile = byId(ctx, 'user_profiles', ctx.user?.id);
  const roles = (profile?.role as string[] | undefined) ?? [];
  if (!profile?.tenant_id || !roles.includes('tenant_admin')) throw new DemoRpcError('tenant_admin role required');
  return profile.tenant_id as string;
}

function owedByEngagement(ctx: DemoContext, engagement: Row, hasRequest: boolean): number {
  const classPriceMinor = byId(ctx, 'offerings', engagement.offering_id)?.price_minor as number | null | undefined;
  if (classPriceMinor == null) return 0;
  if (engagement.status === 'pending_payment') {
    return hasRequest ? 0 : savedEnrolmentFirstPayment(engagement, classPriceMinor).amountMinor;
  }
  const schedule = rows(ctx, 'billing_schedules').find((s) => s.engagement_id === engagement.id);
  if (!schedule) return 0;
  const period = dueMonth(schedule.next_billing_date as string);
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

const owed: FunctionHandler = (body, ctx) => {
  const tenantId = adminTenant(ctx);
  const personId = (body.person_id as string | null | undefined) ?? null;
  const forClient = (row: Row) => !personId || row.person_id === personId;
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
    .filter((e) => e.status === 'pending_payment' || (e.status === 'active' && e.billing_status === 'past_due'))
    .map((e) => {
      const offering = offeringOf(e);
      const schedule = rows(ctx, 'billing_schedules').find((s) => s.engagement_id === e.id);
      return {
        id: e.id as string,
        person_id: e.person_id as string,
        status: e.status as string,
        billing_status: (e.billing_status as string | null) ?? null,
        created_at: e.created_at as string,
        updated_at: (e.updated_at as string | null) ?? null,
        person: personName(e.person_id),
        offering: offering ? { name: offering.name as string, currency: (offering.currency as string | null) ?? null } : null,
        last_attempt_at: (schedule?.last_attempt_at as string | null) ?? null,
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
  });
  return { items };
};

export const owedFunctions: Record<string, FunctionHandler> = { owed };
