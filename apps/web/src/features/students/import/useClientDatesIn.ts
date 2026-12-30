import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_DATE_ORDER, readTabDates, type TabDates } from '@/features/import/sheetDates';
import { refreshClientLists } from '@/lib/clientLists';
import { queryKeys } from '@/lib/queryKeys';
import type { ImportClient } from './clientImportRows';
import type { ClientImportBatch } from './clientImportService';
import { ClientImportUndoService } from './clientImportUndo';
import { readProjectDays, toLookUp, withoutSwappedProjects } from './clientProjectDays';

/** Beside the column matches on a client import: how the tab's dates were read. No heading starts like this. */
export const DATES_IN_MAPPING = '#dates';
export const datesForMapping = (dates: TabDates): Record<string, string> => ({ [DATES_IN_MAPPING]: JSON.stringify(dates) });

/** How an earlier import read its dates; those before 30 Dec 2026 don't say, and day first was already filled in. */
function howRead(batch: ClientImportBatch): TabDates {
  const kept = batch.mapping?.[DATES_IN_MAPPING];
  try {
    return readTabDates(typeof kept === 'string' ? JSON.parse(kept) : null) ?? { order: DEFAULT_DATE_ORDER, turnBack: [] };
  } catch {
    return { order: DEFAULT_DATE_ORDER, turnBack: [] };
  }
}

/** Pure: imports of this very tab, not undone, that read its dates the other way round. */
export function readTheOtherWay(
  batches: readonly ClientImportBatch[],
  tab: { fileName: string; sheetName: string | null },
  now: TabDates,
): ClientImportBatch[] {
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((h) => b.includes(h));
  return batches.filter((b) => {
    if (b.undone_at || b.file_name !== tab.fileName || (b.sheet_name ?? null) !== tab.sheetName) return false;
    const before = howRead(b);
    return before.order !== now.order || !same(before.turnBack, now.turnBack);
  });
}

/** A client tab that came in the other way round: what to undo, and which projects are here already. */
export function useClientDatesIn<C extends ImportClient>(
  tenantId: string | undefined,
  clients: C[],
  { tab, batches, answers, open }: {
    tab: { fileName: string; sheetName: string | null };
    /** Earlier client imports, where this studio can undo them. */
    batches: readonly ClientImportBatch[];
    answers: TabDates;
    /** The tab is not in yet. */
    open: boolean;
  },
) {
  const queryClient = useQueryClient();
  const people = useMemo(() => toLookUp(clients), [clients]);
  const needed = !!tenantId && people.length > 0;
  const options = { queryKey: queryKeys.importProjectDays(tenantId, people), queryFn: () => readProjectDays(tenantId ?? '', people) };
  const { data: here } = useQuery({ ...options, enabled: needed && open });
  const now = useMemo(() => (needed && here ? withoutSwappedProjects(clients, here) : { clients, swapped: 0 }), [needed, here, clients]);

  // Pending until everything is read again, so Import waits for what the undo left.
  const undo = useMutation({
    mutationFn: async (toUndo: ClientImportBatch[]) => {
      for (const b of toUndo) await ClientImportUndoService.undo(b.id);
    },
    onSettled: () =>
      Promise.all([
        refreshClientLists(queryClient),
        ...[
          queryKeys.clientImportBatches(),
          queryKeys.clientImportMatches(),
          queryKeys.importProjectDays(),
          queryKeys.jobs(),
          queryKeys.ownValues(),
          queryKeys.importMatches(),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ]),
  });

  return {
    readBefore: open ? readTheOtherWay(batches, tab, answers) : [],
    /** What goes in: without the projects that are here already the other way round. */
    clients: now.clients,
    swapped: now.swapped,
    undo,
    /** Looked up again as the import starts. If it can't be read the import stops with nothing saved. */
    check: async (): Promise<C[]> =>
      needed ? withoutSwappedProjects(clients, await queryClient.fetchQuery({ ...options, staleTime: 0 })).clients : clients,
  };
}
