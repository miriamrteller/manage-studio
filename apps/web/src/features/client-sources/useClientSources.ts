import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { LEAD_CHANNELS, type LeadChannel } from '@shared/leadChannels';
import { cameFromKey, type CameFrom } from '@shared/clientSources';
import { ClientSourceService, type ClientSourceRow } from './clientSourceService';

/** One choice in "Where did they come from?". */
export interface CameFromOption {
  key: string;
  label: string;
  cameFrom: CameFrom;
  /** One of the studio's own names (not a ready-made channel). */
  own: boolean;
}

/** The words for a ready-made channel. */
export function channelLabelKey(channel: LeadChannel): string {
  return `pages.crm.leads.channel_${channel}`;
}

/**
 * The studio's "where clients come from" list: our ready-made channels it has not hidden,
 * then its own names. `labelOf` names any choice, hidden or not.
 */
export function useClientSources() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const query = useQuery({
    queryKey: queryKeys.clientSources(tenant?.id),
    queryFn: () => ClientSourceService.list(tenant!.id),
    enabled: !!tenant?.id,
    staleTime: 5 * 60_000,
  });
  const rows: ClientSourceRow[] = useMemo(() => query.data ?? [], [query.data]);

  return useMemo(() => {
    const hiddenChannels = new Set(rows.filter((r) => r.channel && r.hidden).map((r) => r.channel!));
    const ready: CameFromOption[] = LEAD_CHANNELS.map((channel) => ({
      key: `c:${channel}`,
      label: t(channelLabelKey(channel)),
      cameFrom: { channel, source_id: null },
      own: false,
    }));
    const own: CameFromOption[] = rows
      .filter((r) => r.name)
      .map((r) => ({ key: `s:${r.id}`, label: r.name!, cameFrom: { channel: null, source_id: r.id }, own: true }));
    const hiddenOwn = new Set(rows.filter((r) => r.name && r.hidden).map((r) => r.id));
    const options = [
      ...ready.filter((o) => !hiddenChannels.has(o.cameFrom.channel!)),
      ...own.filter((o) => !hiddenOwn.has(o.cameFrom.source_id!)),
    ];
    const byKey = new Map([...ready, ...own].map((o) => [o.key, o]));
    const labelOf = (cameFrom: CameFrom): string | null => {
      const key = cameFromKey(cameFrom);
      return key ? byKey.get(key)?.label ?? null : null;
    };
    return { rows, options, labelOf, hiddenChannels, isLoading: query.isLoading };
  }, [rows, t, query.isLoading]);
}
