import { useCallback, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { OwnColumnsService, type OwnColumn } from './ownColumnsService';

const storageKey = (tenantId: string) => `opalswift.own-list-columns.${tenantId}`;

function readChosen(tenantId: string | undefined): string[] {
  if (!tenantId) return [];
  try {
    const raw = localStorage.getItem(storageKey(tenantId));
    const ids: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * The Clients list's "Choose columns" (owner, 24 Dec 2026): which of the studio's own columns
 * show in the list, kept on this device. Hidden columns are never offered.
 */
export function useOwnListColumns(enabled: boolean) {
  const tenant = useTenant();
  const columnsQuery = useQuery({
    queryKey: queryKeys.ownColumns(tenant?.id),
    queryFn: () => OwnColumnsService.list(),
    enabled: enabled && !!tenant?.id,
    staleTime: 5 * 60_000,
  });
  const [chosenIds, setChosenIds] = useState<string[]>(() => readChosen(tenant?.id));

  const columns: OwnColumn[] = useMemo(
    () => (enabled ? (columnsQuery.data ?? []).filter((c) => !c.hidden) : []),
    [enabled, columnsQuery.data],
  );
  const chosen = useMemo(() => columns.filter((c) => chosenIds.includes(c.id)), [columns, chosenIds]);

  const toggle = useCallback(
    (id: string) =>
      setChosenIds((prev) => {
        const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
        if (tenant?.id) {
          try {
            localStorage.setItem(storageKey(tenant.id), JSON.stringify(next));
          } catch {
            // A device that won't keep it still shows the columns until the page is left.
          }
        }
        return next;
      }),
    [tenant?.id],
  );

  return { columns, chosen, toggle };
}
