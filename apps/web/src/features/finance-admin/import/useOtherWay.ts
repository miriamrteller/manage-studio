import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryKeys';
import { FinanceImportService } from './financeImportService';
import type { BuildResult } from './importRows';
import { findOtherWay, readSavedImports, withoutRows } from './otherWay';
import { refreshFinanceImports } from './refreshFinanceImports';

/** Rows of this tab that are in already with the day and month the other way round, and the way to undo them. */
export function useOtherWay(
  tenantId: string | undefined,
  read: BuildResult | null,
  { fileName, sheetName }: { fileName: string; sheetName: string | null },
  enabled: boolean,
) {
  const queryClient = useQueryClient();
  // Only a tab with dates that can be read both ways has anything to look up.
  const needed = !!tenantId && !!read && read.otherWay.size > 0;
  const options = { queryKey: queryKeys.importSavedRows(tenantId), queryFn: () => readSavedImports(tenantId ?? '') };
  const { data: saved } = useQuery({ ...options, enabled: enabled && needed });
  const found = useMemo(
    () => (read && needed && saved ? findOtherWay(read.otherWay, saved, { fileName, sheetName }) : null),
    [read, needed, saved, fileName, sheetName],
  );
  const built = useMemo(() => (read && found ? withoutRows(read, found.leaveOut) : read), [read, found]);

  // Pending until everything is read again, so Import waits for what the undo left.
  const undo = useMutation({
    mutationFn: async (batchIds: string[]) => {
      for (const id of batchIds) await FinanceImportService.undo(id);
    },
    onSettled: () => refreshFinanceImports(queryClient, tenantId),
  });

  return {
    /** What the import button counts and sends. */
    built,
    found,
    undo,
    /**
     * Looked up again as the import starts. If it can't be read the import stops with nothing
     * saved: going on could count the same money twice.
     */
    check: async (): Promise<BuildResult> => {
      if (!read) throw new Error('nothing to import');
      if (!needed) return read;
      const now = await queryClient.fetchQuery({ ...options, staleTime: 0 });
      return withoutRows(read, findOtherWay(read.otherWay, now, { fileName, sheetName }).leaveOut);
    },
  };
}
