import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { FEATURES } from '@shared/index';
import { lookupPeriodRange, lookupsFor, type LookupPeriod, type NamedClass, type NamedPerson } from '@shared/studioLookups';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useHasFeature } from '@/hooks/useHasFeature';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { supabase } from '@/lib/supabase';
import { useTranslation } from 'react-i18next';
import { formatDate, localeFor } from '@shared/format';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { PaymentsLogService } from '@/features/finance-admin/services/paymentsLogService';
import { getJerusalemMonthRange, getJerusalemPreviousMonthRange } from '@/features/finance-admin/lib/periods';
import { PERSON_PHONE_SELECT, personPhoneFromRow, type PersonPhoneRow } from '@/lib/personPhone';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useClassCardsEnabled } from '@/features/class-cards/hooks/useClassCardsEnabled';
import { fetchPersonClassCards } from '@/features/class-cards/service';
import { fetchClassRegister } from '@/features/attendance/service';
import { AppointmentsService } from '@/features/scheduling/appointmentsService';

export const ASK_ABOUT_STUDIO_RELEASE = 'ask_about_your_studio';
/** Step 2: classes, bookings and projects lookups. */
export const ASK_ABOUT_CLASSES_RELEASE = 'ask_about_classes_bookings';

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

/** The period's days (Israel calendar). This month and last month exactly as Finance shows them. */
export function incomeRange(period: LookupPeriod, now: Date = new Date()) {
  if (period === 'last_month') return getJerusalemPreviousMonthRange(now);
  if (period === 'this_month') return getJerusalemMonthRange(now);
  return lookupPeriodRange(period, now);
}

/** The lookups that fit what this studio works with (Settings › Business), sent with a question. */
export function useStudioLookups() {
  const modes = useWorkModes();
  const classCards = useClassCardsEnabled();
  const step2 = useIsReleased()(ASK_ABOUT_CLASSES_RELEASE);
  return lookupsFor({
    classes: step2 && modes.classes,
    classCards,
    appointments: step2 && modes.appointments,
    projects: step2 && modes.projects,
  });
}

export interface StudioClassRow extends NamedClass {
  start_time: string | null;
}

/** The studio's classes, to find the one a question names ("Tuesday ballet"). */
export function useStudioClassList(enabled: boolean) {
  const tenant = useTenant();
  return useQuery({
    queryKey: queryKeys.askAboutStudio(tenant?.id, 'classes'),
    enabled: enabled && !!tenant?.id,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<StudioClassRow[]> => {
      const { data, error } = await supabase
        .from('offerings')
        .select('id, name, day_of_week, start_time')
        .eq('tenant_id', tenant!.id)
        .eq('offering_type', 'class')
        .neq('status', 'cancelled')
        .order('name');
      if (error) throw error;
      return (data ?? []) as StudioClassRow[];
    },
  });
}

/** A class's register on one date: the same call and cache as the class register itself. */
export function useClassRegisterOn(offeringId: string | null, date: string) {
  return useQuery({
    queryKey: queryKeys.attendance('register', offeringId, date),
    enabled: !!offeringId,
    queryFn: () => fetchClassRegister(offeringId!, date),
  });
}

/** A client's class cards: the same call and cache as the cards on the client's page. */
export function usePersonCards(personId: string) {
  return useQuery({ queryKey: queryKeys.classCards('person', personId), queryFn: () => fetchPersonClassCards(personId) });
}

/** Bookings (appointments and projects): the same calls and caches as the client's page and the Diary list. */
export function useBookingRows(personId?: string) {
  const tenant = useTenant();
  return useQuery({
    queryKey: personId ? queryKeys.personBookings(tenant?.id, personId) : queryKeys.appointments(tenant?.id),
    enabled: !!tenant?.id,
    queryFn: () => AppointmentsService.list(tenant as never, personId),
  });
}

/** A date as the asker reads it ("24 Dec 2026"). */
export function useLookupDay() {
  const { i18n } = useTranslation();
  return (iso: string) => formatDate(iso, localeFor(i18n.language));
}
