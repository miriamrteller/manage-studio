import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isOsekPaturStudio, osekPaturHidden, osekPaturOwed, osekPaturState, type OsekPaturState } from '@shared/osekPatur';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { useOwed } from '../hooks/useOwed';
import { fetchOsekPaturYear } from './osekPaturService';

/** Under the Finance totals' key, so what refreshes them (a payment recorded, refunded or imported) refreshes this. */
export const osekPaturQueryKey = (tenantId: string | undefined) => queryKeys.financeSummary(tenantId, 'osek-patur');

/** The studio's year. `isPatur` is false for every studio the limit isn't for. */
export function useOsekPaturYear() {
  const tenant = useTenant();
  const query = useQuery({
    queryKey: osekPaturQueryKey(tenant?.id),
    enabled: !!tenant?.id,
    queryFn: () => fetchOsekPaturYear(tenant!.id),
    // A warning about money is never read from an old copy: opening Finance or Home asks again.
    staleTime: 0,
  });
  return { ...query, isPatur: !!query.data && isOsekPaturStudio(query.data.status, query.data.currency) };
}

export interface OsekPatur {
  state: OsekPaturState;
  /** The studio pressed "Hide for now" on this warning: it shows quietly, under the figures. */
  hidden: boolean;
  elsewhereMinor: number;
  /** What clients owe that can still come in this year. */
  owedMinor: number;
  /** What clients owe couldn't be read, so it isn't counted. */
  owedFailed: boolean;
}

/** How close the studio is to the osek patur limit: null for a studio it isn't for, or while loading. */
export function useOsekPatur() {
  const year = useOsekPaturYear();
  const owed = useOwed({ enabled: year.isPatur });
  const { data, isPatur } = year;
  const owedMinor = data ? osekPaturOwed(owed.items, Number(data.today.slice(0, 4))) : 0;
  const owedFailed = !!owed.error;

  const osekPatur = useMemo((): OsekPatur | null => {
    if (!data || !isPatur || owed.isLoading) return null;
    const state = osekPaturState({ today: data.today, months: data.months, elsewhereMinor: data.elsewhere_minor, owedMinor });
    return { state, hidden: osekPaturHidden(state.step, data.hidden_step), elsewhereMinor: data.elsewhere_minor, owedMinor, owedFailed };
  }, [data, isPatur, owed.isLoading, owedMinor, owedFailed]);

  return {
    osekPatur,
    isLoading: year.isLoading || (isPatur && owed.isLoading),
    error: year.error,
    refetch: year.refetch,
  };
}
