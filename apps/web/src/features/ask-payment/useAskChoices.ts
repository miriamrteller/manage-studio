import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { useOwed } from '@/features/finance-admin/hooks/useOwed';
import { useStudioOfferings } from '@/features/finance/hooks/usePayableItems';
import type { JobPaymentRequestStatus } from '@shared/jobPayments';
import { queryKeys } from '@/lib/queryKeys';
import { PERSON_PHONE_SELECT, personPhoneFromRow, type PersonPhoneRow } from '@/lib/personPhone';
import { askChoices, type AskProject } from './askChoices';

interface ClientRow {
  phone: string | null;
  projects: AskProject[];
}

/** The client's phone (for WhatsApp) and their projects that still have something to ask for. */
async function loadClient(tenantId: string, personId: string): Promise<ClientRow> {
  const [{ data: person, error: personError }, { data: jobs, error: jobError }] = await Promise.all([
    supabase.from('people').select(PERSON_PHONE_SELECT).eq('id', personId).eq('tenant_id', tenantId).maybeSingle(),
    supabase
      .from('job_details')
      .select('engagement_id, job_status, engagements!inner(person_id, status, offerings(name, price_minor))')
      .eq('tenant_id', tenantId)
      .eq('engagements.person_id', personId)
      .neq('job_status', 'cancelled'),
  ]);
  if (personError) throw personError;
  if (jobError) throw jobError;
  const rows = ((jobs ?? []) as unknown as Array<{
    engagement_id: string;
    engagements: { status: string; offerings: { name: string | null; price_minor: number | null } | null } | null;
  }>).filter((j) => j.engagements && !['cancelled', 'withdrawn'].includes(j.engagements.status));
  const ids = rows.map((j) => j.engagement_id);
  const { data: requests, error: requestError } = ids.length
    ? await supabase.from('job_payment_requests').select('engagement_id, amount_minor, status').in('engagement_id', ids)
    : { data: [], error: null };
  if (requestError) throw requestError;
  const list = (requests ?? []) as Array<{ engagement_id: string; amount_minor: number; status: JobPaymentRequestStatus }>;
  return {
    phone: personPhoneFromRow(person as PersonPhoneRow | null),
    projects: rows.map((j) => ({
      engagementId: j.engagement_id,
      packageName: j.engagements?.offerings?.name ?? null,
      priceMinor: j.engagements?.offerings?.price_minor ?? null,
      requests: list.filter((r) => r.engagement_id === j.engagement_id),
    })),
  };
}

/** Everything "Ask for a payment" needs about one client, prefilled from what OpalSwift knows. */
export function useAskChoices(personId: string | null) {
  const tenant = useTenant();
  const owed = useOwed({ personId, enabled: !!personId });
  const offerings = useStudioOfferings();
  const client = useQuery({
    queryKey: queryKeys.askPaymentClient(tenant?.id, personId),
    enabled: !!tenant?.id && !!personId,
    queryFn: () => loadClient(tenant!.id, personId!),
  });
  const choices = useMemo(
    () => askChoices({ owed: personId ? owed.items : [], projects: client.data?.projects ?? [] }),
    [owed.items, client.data?.projects, personId],
  );
  return {
    choices,
    offerings: offerings.data ?? [],
    phone: client.data?.phone ?? null,
    isLoading: !!personId && (owed.isLoading || client.isLoading),
  };
}
