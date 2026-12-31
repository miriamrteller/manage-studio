import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import {
  savedEnrolmentFirstPayment,
  savedEnrolmentMonthlyPayment,
  type EngagementDiscountRow,
} from '@shared/classCharge';
import { firstMonthToPay } from '@shared/monthlyFees';
import type { RecordMethod } from '@shared/paymentMethods';
import { COLLECTABLE_JOB_PAYMENT_STATUSES, isCollectable } from '@shared/jobPaymentRequestState';

import { queryKeys } from '@/lib/queryKeys';
/** Something a payment can be for. Picking it records the payment the way its own screen does. */
export type PayableItem =
  | { kind: 'first'; key: string; engagementId: string; offeringId?: string; name: string; amountMinor: number | null }
  | { kind: 'monthly'; key: string; engagementId: string; offeringId?: string; name: string; amountMinor: number | null }
  /** What is left of a month (or of the term, period 'term') paid in parts. */
  | { kind: 'part'; key: string; engagementId: string; offeringId?: string; name: string; amountMinor: number; period: string; paidMinor: number; dueMinor: number }
  | {
      kind: 'job';
      key: string;
      requestId: string;
      name: string;
      amountMinor: number;
      /** A class card or shop order: what the customer gets after part of it is paid. */
      forWhat?: 'class_card' | 'shop_order' | null;
      /** The rest of a payment due that was paid in part. */
      restOf?: boolean;
    }
  | { kind: 'offering'; key: string; offeringId: string; name: string; amountMinor: number | null };

interface PlanRow {
  amount_minor: number | null;
  next_billing_date: string | null;
  last_attempt_at?: string | null;
}

interface EngagementRow extends EngagementDiscountRow {
  id: string;
  status: string;
  term_price?: unknown;
  own_monthly_minor?: number | null;
  offering: { id: string; name: string; price_minor: number | null; billing_mode: string | null; season?: { start_date: string | null } | null } | null;
  /** The monthly plan: its own amount and the month it is on. */
  billing_schedule?: PlanRow | PlanRow[] | null;
}

/** A month paid in parts, with what is left (enrolment_month_balances). */
export interface PartBalanceRow {
  engagement_id: string;
  period: string;
  due_minor: number;
  paid_minor: number;
  left_minor: number;
}

function scheduleOf(e: EngagementRow) {
  const s = e.billing_schedule;
  return (Array.isArray(s) ? s[0] : s) ?? null;
}

/**
 * Pure: a client's open items, first payments and monthly plans before project payments.
 * A pending enrolment or booking takes its first payment; an active monthly plan takes the
 * month due.
 */
export function openItemsFrom(
  engagements: EngagementRow[],
  requests: Array<{
    id: string;
    label: string;
    amount_minor: number;
    status: string;
    class_card_id?: string | null;
    shop_order_id?: string | null;
    rest_of_request_id?: string | null;
  }>,
  balances: PartBalanceRow[] = [],
): PayableItem[] {
  const items: PayableItem[] = [];
  for (const e of engagements) {
    const name = e.offering?.name ?? '';
    const price = e.offering?.price_minor ?? null;
    const offeringId = e.offering?.id;
    const schedule = scheduleOf(e);
    // Months paid in parts come first: what is left of each.
    const parts = balances.filter((b) => b.engagement_id === e.id && b.left_minor > 0);
    for (const b of parts) {
      items.push({
        kind: 'part',
        key: `part:${e.id}:${b.period}`,
        engagementId: e.id,
        offeringId,
        name,
        amountMinor: b.left_minor,
        period: b.period,
        paidMinor: b.paid_minor,
        dueMinor: b.due_minor,
      });
    }
    const monthDue = schedule?.next_billing_date
      ? firstMonthToPay({ next_billing_date: schedule.next_billing_date, last_attempt_at: schedule.last_attempt_at, season_start: e.offering?.season?.start_date })
      : null;
    if (e.status === 'pending_payment') {
      const amountMinor = price === null ? null : savedEnrolmentFirstPayment(e, price).amountMinor;
      items.push({ kind: 'first', key: `first:${e.id}`, engagementId: e.id, offeringId, name, amountMinor });
    } else if (e.status === 'active' && e.offering?.billing_mode === 'recurring' && !parts.some((b) => b.period === monthDue)) {
      // The plan's own amount (set from the same calculator), else the month from the enrolment.
      const amountMinor =
        schedule?.amount_minor != null && schedule.amount_minor > 0
          ? schedule.amount_minor
          : price === null
            ? null
            : savedEnrolmentMonthlyPayment(e, price);
      items.push({ kind: 'monthly', key: `monthly:${e.id}`, engagementId: e.id, offeringId, name, amountMinor });
    }
  }
  for (const r of requests) {
    if (isCollectable(r.status)) {
      items.push({
        kind: 'job',
        key: `job:${r.id}`,
        requestId: r.id,
        name: r.label,
        amountMinor: r.amount_minor,
        forWhat: r.class_card_id ? 'class_card' : r.shop_order_id ? 'shop_order' : null,
        restOf: Boolean(r.rest_of_request_id),
      });
    }
  }
  return items;
}

/** The chosen client's open items (enrolments and bookings to pay, monthly plans, project payments). */
export function useOpenItems(personId: string | null) {
  const tenant = useTenant();
  return useQuery({
    queryKey: queryKeys.recordPaymentOpenItems(tenant?.id, personId),
    enabled: !!tenant?.id && !!personId,
    queryFn: async () => {
      const { data: engagements, error } = await supabase
        .from('engagements')
        .select(
          'id, status, discount_minor, first_discount_minor, discount_lines, term_price, own_monthly_minor, ' +
            'offering:offerings(id, name, price_minor, billing_mode, season:seasons(start_date)), billing_schedule:billing_schedules(amount_minor, next_billing_date, last_attempt_at)',
        )
        .eq('tenant_id', tenant!.id)
        .eq('person_id', personId!)
        .in('status', ['pending_payment', 'active', 'pending_waiver']);
      if (error) throw error;
      const ids = ((engagements ?? []) as unknown as Array<{ id: string }>).map((e) => e.id);
      const { data: balances, error: balanceError } = ids.length
        ? await supabase
            .from('enrolment_month_balances')
            .select('engagement_id, period, due_minor, paid_minor, left_minor')
            .in('engagement_id', ids)
            .gt('left_minor', 0)
        : { data: [], error: null };
      if (balanceError) throw balanceError;
      const { data: requests, error: requestError } = await supabase
        .from('job_payment_requests')
        .select('id, label, amount_minor, status, class_card_id, shop_order_id, rest_of_request_id, engagement:engagements!inner(person_id)')
        .eq('tenant_id', tenant!.id)
        .eq('engagement.person_id', personId!)
        .in('status', COLLECTABLE_JOB_PAYMENT_STATUSES);
      if (requestError) throw requestError;
      // What was asked for through the client's hidden pay-through record (Ask for a payment,
      // shop orders): row security hides that record, so the join above can't see these.
      const { data: payThroughId, error: payThroughError } = await supabase.rpc('pay_through_engagement_id', {
        p_person_id: personId!,
      });
      if (payThroughError) throw payThroughError;
      const { data: payThrough, error: payThroughRequestError } = payThroughId
        ? await supabase
            .from('job_payment_requests')
            .select('id, label, amount_minor, status, class_card_id, shop_order_id, rest_of_request_id')
            .eq('engagement_id', payThroughId)
            .in('status', COLLECTABLE_JOB_PAYMENT_STATUSES)
        : { data: [], error: null };
      if (payThroughRequestError) throw payThroughRequestError;
      const allRequests = [
        ...(requests ?? []),
        ...(payThrough ?? []).map((r) => ({ ...r, engagement: { person_id: personId! } })),
      ];
      return openItemsFrom(
        (engagements ?? []) as unknown as EngagementRow[],
        allRequests as unknown as Parameters<typeof openItemsFrom>[1],
        (balances ?? []) as unknown as PartBalanceRow[],
      );
    },
  });
}

/** What the studio sells (its classes, services and packages), for a payment not linked to an item. */
export function useStudioOfferings() {
  const tenant = useTenant();
  return useQuery({
    queryKey: queryKeys.recordPaymentOfferings(tenant?.id),
    enabled: !!tenant?.id,
    queryFn: async (): Promise<PayableItem[]> => {
      const { data, error } = await supabase
        .from('offerings')
        .select('id, name, price_minor')
        .eq('tenant_id', tenant!.id)
        .neq('status', 'cancelled')
        .order('name');
      if (error) throw error;
      return ((data ?? []) as Array<{ id: string; name: string; price_minor: number | null }>).map((o) => ({
        kind: 'offering',
        key: `offering:${o.id}`,
        offeringId: o.id,
        name: o.name,
        amountMinor: o.price_minor,
      }));
    },
  });
}

/** The method the studio used for its last payment recorded by hand (prefill), if any. */
export function useLastManualMethod(): RecordMethod | null {
  const tenant = useTenant();
  const query = useQuery({
    queryKey: queryKeys.recordPaymentLastMethod(tenant?.id),
    enabled: !!tenant?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('payments')
        .select('payment_method')
        .eq('tenant_id', tenant!.id)
        .eq('provider', 'manual')
        .order('created_at', { ascending: false })
        .limit(1);
      if (error) throw error;
      return ((data ?? [])[0]?.payment_method as string | undefined) ?? null;
    },
  });
  const value = query.data;
  return value === 'cash' || value === 'bank_transfer' || value === 'bit' ? value : null;
}
