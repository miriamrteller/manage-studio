import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import {
  groupOwedByClient,
  owedItemsFrom,
  type OwedBalanceRow,
  type OwedClient,
  type OwedEngagementRow,
  type OwedItem,
  type OwedRequestRow,
} from '../lib/owed';

export const OWED_QUERY_KEY = 'owed-to-studio';

const REQUEST_COLUMNS =
  'id, label, amount_minor, currency, status, due_date, sent_at, created_at, public_token, class_card_id, shop_order_id, ' +
  'engagement:engagements!inner(id, person_id, person:people(name), offering:offerings(name))';

const ENGAGEMENT_COLUMNS =
  'id, person_id, status, billing_status, created_at, updated_at, term_price, own_monthly_minor, discount_minor, first_discount_minor, discount_lines, ' +
  'person:people(name), offering:offerings(name, price_minor, currency), billing_schedule:billing_schedules(last_attempt_at, amount_minor)';

/** Ids in chunks, so a long list never makes a URL too long. */
function chunks<T>(list: T[], size = 150): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const BALANCE_COLUMNS =
  'engagement_id, period, due_minor, paid_minor, left_minor, first_paid_at, ' +
  'engagement:engagements!inner(id, person_id, status, person:people(name), offering:offerings(name, currency))';

async function loadOwed(tenantId: string, currency: string, personId: string | null): Promise<OwedItem[]> {
  let requestQuery = supabase
    .from('job_payment_requests')
    .select(REQUEST_COLUMNS)
    .eq('tenant_id', tenantId)
    .in('status', ['pending', 'sent']);
  if (personId) requestQuery = requestQuery.eq('engagement.person_id', personId);

  let engagementQuery = supabase
    .from('engagements')
    .select(ENGAGEMENT_COLUMNS)
    .eq('tenant_id', tenantId)
    .or('status.eq.pending_payment,and(status.eq.active,billing_status.eq.past_due)');
  if (personId) engagementQuery = engagementQuery.eq('person_id', personId);

  // Months paid in parts, with something still to pay (owner, 17 Dec 2026).
  let balanceQuery = supabase
    .from('enrolment_month_balances')
    .select(BALANCE_COLUMNS)
    .eq('tenant_id', tenantId)
    .gt('left_minor', 0);
  if (personId) balanceQuery = balanceQuery.eq('engagement.person_id', personId);

  const [requestsResult, engagementsResult, balancesResult] = await Promise.all([requestQuery, engagementQuery, balanceQuery]);
  if (requestsResult.error) throw requestsResult.error;
  if (engagementsResult.error) throw engagementsResult.error;
  if (balancesResult.error) throw balancesResult.error;
  const balances = (balancesResult.data ?? []) as unknown as OwedBalanceRow[];
  const requests = (requestsResult.data ?? []) as unknown as OwedRequestRow[];
  const engagements = (engagementsResult.data ?? []) as unknown as OwedEngagementRow[];

  const requestIds = requests.map((r) => r.id);
  const pendingIds = engagements.filter((e) => e.status === 'pending_payment').map((e) => e.id);

  const engagementsWithRequests = new Set<string>();
  const photoOrderRequests = new Set<string>();
  const proofs = new Set<string>();
  await Promise.all([
    ...chunks(pendingIds).map(async (ids) => {
      const { data, error } = await supabase.from('job_payment_requests').select('engagement_id').in('engagement_id', ids);
      if (error) throw error;
      for (const row of data ?? []) engagementsWithRequests.add(row.engagement_id as string);
    }),
    ...chunks(requestIds).map(async (ids) => {
      const { data, error } = await supabase
        .from('job_photo_orders')
        .select('job_payment_request_id')
        .in('job_payment_request_id', ids);
      if (error) throw error;
      for (const row of data ?? []) if (row.job_payment_request_id) photoOrderRequests.add(row.job_payment_request_id as string);
    }),
    ...chunks(requestIds).map(async (ids) => {
      const { data, error } = await supabase
        .from('client_payment_proofs')
        .select('payment_request_id')
        .in('payment_request_id', ids)
        .not('proof_sent_at', 'is', null);
      if (error) throw error;
      for (const row of data ?? []) if (row.payment_request_id) proofs.add(row.payment_request_id as string);
    }),
    ...chunks(pendingIds).map(async (ids) => {
      const { data, error } = await supabase
        .from('client_payment_proofs')
        .select('engagement_id')
        .in('engagement_id', ids)
        .not('proof_sent_at', 'is', null);
      if (error) throw error;
      for (const row of data ?? []) if (row.engagement_id) proofs.add(row.engagement_id as string);
    }),
  ]);

  return owedItemsFrom({ requests, engagements, engagementsWithRequests, photoOrderRequests, proofs, defaultCurrency: currency, balances });
}

/**
 * What clients owe: the whole studio, or one client (personId). The same numbers everywhere:
 * Finance > Owed to you, the Owes box and column on People, and Home's money line.
 */
export function useOwed(options: { personId?: string | null; enabled?: boolean } = {}) {
  const tenant = useTenant();
  const personId = options.personId ?? null;
  const query = useQuery({
    queryKey: [OWED_QUERY_KEY, tenant?.id, personId],
    enabled: (options.enabled ?? true) && !!tenant?.id,
    queryFn: () => loadOwed(tenant!.id, tenant?.currency || 'ILS', personId),
  });
  const clients: OwedClient[] = useMemo(() => groupOwedByClient(query.data ?? []), [query.data]);
  return { items: query.data ?? [], clients, isLoading: query.isLoading, error: query.error };
}
