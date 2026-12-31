import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { DEFAULT_TAB_DATES, datesOfMapping, sameReading, type TabDates } from '@/features/import/sheetDates';
import { refreshClientLists } from '@/lib/clientLists';
import { queryKeys } from '@/lib/queryKeys';
import type { ImportClient } from './clientImportRows';
import type { ClientImportBatch } from './clientImportService';
import { ClientImportUndoService } from './clientImportUndo';
import { readProjectDays, toLookUp, withoutSwappedProjects } from './clientProjectDays';

/** How an earlier import read its dates; one that doesn't say is from when day first was filled in. */
const howRead = (batch: ClientImportBatch): TabDates => datesOfMapping(batch.mapping) ?? DEFAULT_TAB_DATES;

/** Pure: imports of this very tab, not undone, that read its dates the other way round. */
export function readTheOtherWay(
  batches: readonly ClientImportBatch[],
  tab: { fileName: string; sheetName: string | null },
  now: TabDates,
): ClientImportBatch[] {
  return batches.filter((b) => !b.undone_at && b.file_name === tab.fileName && (b.sheet_name ?? null) === tab.sheetName && !sameReading(howRead(b), now));
}

/**
 * Pure: whether a client's project could be from an import that read its date the other way round.
 * If every import read dates as this one does, a project on the mirrored day is one of its own. Not
 * known yet counts as could be; an undone import counts, as it leaves projects in use.
 */
export const mayBeSwapped = (batches: readonly ClientImportBatch[] | undefined, now: TabDates): boolean =>
  !batches || batches.some((b) => !sameReading(howRead(b), now));

/** A client tab that came in the other way round: what to undo, and which projects are here already. */
export function useClientDatesIn<C extends ImportClient>(
  tenantId: string | undefined,
  clients: C[],
  { tab, batches, canUndo, answers, open }: {
    tab: { fileName: string; sheetName: string | null };
    /** Earlier client imports, once they are read. */
    batches: readonly ClientImportBatch[] | undefined;
    /** This studio can undo a client import, and the tab has dates to change. */
    canUndo: boolean;
    answers: TabDates;
    /** The tab is not in yet. */
    open: boolean;
  },
) {
  const queryClient = useQueryClient();
  const people = useMemo(() => toLookUp(clients), [clients]);
  const needed = !!tenantId && people.length > 0 && mayBeSwapped(batches, answers);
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
    readBefore: open && canUndo ? readTheOtherWay(batches ?? [], tab, answers) : [],
    /** What goes in: without the projects that are here already the other way round. */
    clients: now.clients,
    swapped: now.swapped,
    undo,
    /** Looked up again as the import starts. If it can't be read the import stops with nothing saved. */
    check: async (): Promise<C[]> =>
      needed ? withoutSwappedProjects(clients, await queryClient.fetchQuery({ ...options, staleTime: 0 })).clients : clients,
  };
}
