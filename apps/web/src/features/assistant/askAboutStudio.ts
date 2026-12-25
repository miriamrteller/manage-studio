import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FEATURES } from '@shared/index';
import type { LookupPeriod, NamedPerson } from '@shared/studioLookups';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useHasFeature } from '@/hooks/useHasFeature';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { supabase } from '@/lib/supabase';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { PaymentsLogService } from '@/features/finance-admin/services/paymentsLogService';
import { getJerusalemMonthRange, getJerusalemPreviousMonthRange } from '@/features/finance-admin/lib/periods';
import { PERSON_PHONE_SELECT, personPhoneFromRow, type PersonPhoneRow } from '@/lib/personPhone';

export const ASK_ABOUT_STUDIO_RELEASE = 'ask_about_your_studio';

/**
 * "Ask OpalSwift about your studio" (owner yes, 24 Dec 2026): the studio admin's own switch
 * (tenants.assistant_studio_data, off by default). `available`: this admin can see the switch
 * (Ask OpalSwift is on for the studio, and the feature has reached it). `on`: switched on.
 */
export function useAskAboutStudio() {
  const tenant = useTenant();
  const { user } = useCurrentUser();
  const { hasFeature } = useHasFeature();
  const isReleased = useIsReleased();
  const queryClient = useQueryClient();
  const roles = user?.role ?? [];
  const isAdmin = roles.includes('tenant_admin') || roles.includes('super_admin');
  const available =
    isAdmin && !!tenant?.id && hasFeature(FEATURES.platform.assistantHelp) && isReleased(ASK_ABOUT_STUDIO_RELEASE);

  const setting = useQuery({
    queryKey: queryKeys.askAboutStudio(tenant?.id),
    enabled: available,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tenants')
        .select('assistant_studio_data')
        .eq('id', tenant!.id)
        .maybeSingle();
      if (error) throw error;
      return data?.assistant_studio_data === true;
    },
  });

  const save = useMutation({
    mutationFn: async (on: boolean) => {
      const { error } = await supabase.rpc('set_tenant_assistant_studio_data', { p_tenant_id: tenant!.id, p_on: on });
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.askAboutStudio(tenant?.id) }),
  });

  const on = available && (save.isPending && save.variables !== undefined ? save.variables : setting.data === true);
  return { available, on, isLoading: setting.isLoading, save };
}

/**
 * The studio's clients' names, only to take them out of a question before it is sent. Read
 * with the admin's own sign-in (the studio's own people only); never sent anywhere.
 */
export function useStudioPeopleNames(enabled: boolean) {
  const tenant = useTenant();
  return useQuery({
    queryKey: queryKeys.askAboutStudioPeople(tenant?.id),
    enabled: enabled && !!tenant?.id,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<NamedPerson[]> => {
      const people: NamedPerson[] = [];
      // Paged: a big studio has more people than one page.
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from('people')
          .select('id, name')
          .eq('tenant_id', tenant!.id)
          .order('id')
          .range(from, from + 999);
        if (error) throw error;
        people.push(...((data ?? []) as NamedPerson[]));
        if (!data || data.length < 1000) return people;
      }
    },
  });
}

export interface PersonBasics {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
}

/** Name, email and phone of a few clients: the "which one?" choice and the contact answer. */
export function usePeopleBasics(ids: readonly string[]) {
  const tenant = useTenant();
  return useQuery({
    queryKey: queryKeys.askAboutStudioPeople(tenant?.id, 'basics', [...ids].sort().join(',')),
    enabled: !!tenant?.id && ids.length > 0,
    queryFn: async (): Promise<PersonBasics[]> => {
      const { data, error } = await supabase
        .from('people')
        .select(`id, name, email, ${PERSON_PHONE_SELECT}`)
        .eq('tenant_id', tenant!.id)
        .in('id', [...ids]);
      if (error) throw error;
      const rows = ((data ?? []) as unknown as Array<PersonPhoneRow & Omit<PersonBasics, 'phone'>>).map(
        (p): PersonBasics => ({ id: p.id, name: p.name, email: p.email, phone: personPhoneFromRow(p) }),
      );
      // In the order the names were matched.
      return ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is PersonBasics => !!r);
    },
  });
}

/** A client's latest payment that went through, as Finance › Payments shows it. */
export function useLastPayment(personId: string | null) {
  const tenant = useTenant();
  return useQuery({
    queryKey: queryKeys.askAboutStudioPeople(tenant?.id, 'last-payment', personId),
    enabled: !!tenant && !!personId,
    queryFn: async () => {
      const { rows } = await PaymentsLogService.list(tenant!, {
        pageSize: 1,
        filters: { personIds: [personId!], statuses: ['succeeded'] },
      });
      const row = rows[0];
      return row ? { amountMinor: row.total_amount_minor, currency: row.currency, paidAt: row.paid_at ?? row.created_at } : null;
    },
  });
}

/** This month or last month (Israel calendar), as Finance shows it. */
export function incomeRange(period: LookupPeriod, now: Date = new Date()) {
  return period === 'last_month' ? getJerusalemPreviousMonthRange(now) : getJerusalemMonthRange(now);
}
