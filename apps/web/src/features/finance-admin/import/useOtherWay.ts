import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { mayReadOtherwise } from '@/features/import/sheetDates';
import type { TabDatesState } from '@/features/import/useTabDates';
import { queryKeys } from '@/lib/queryKeys';
import { FinanceImportService } from './financeImportService';
import { buildImportRows, type BuildResult, type ImportSettings } from './importRows';
import { findOtherWay, readSavedImports, withoutRows, type Reading, type SavedImports } from './otherWay';
import type { Cell } from './readSpreadsheet';
import { refreshFinanceImports } from './refreshFinanceImports';

/** A tab as it is read now, with all it takes to read it another way. */
export interface ReadTab {
  fileName: string;
  rows: Cell[][];
  headerRow: number;
  settings: ImportSettings;
  today: string;
  currency: string;
}

/** Reads the tab, and leaves out rows that are in already with another date. */
export function useOtherWay(tenantId: string | undefined, tab: ReadTab | null, { answers }: TabDatesState, enabled: boolean) {
  const queryClient = useQueryClient();
  const read = useMemo(() => (tab ? buildImportRows(tab.rows, tab.headerRow, tab.settings, tab.today, tab.currency) : null), [tab]);
  const dateColumn = tab?.settings.columns.find((c) => c.field === 'date');
  // Only a tab with dates that can be read another way has anything to look up.
  const needed = useMemo(
    () => !!tenantId && !!tab && !!dateColumn && tab.rows.slice(tab.headerRow + 1).some((row) => mayReadOtherwise(row[dateColumn.index])),
    [tenantId, tab, dateColumn],
  );
  const options = { queryKey: queryKeys.importSavedRows(tenantId), queryFn: () => readSavedImports(tenantId ?? '') };
  const { data: saved, isLoading } = useQuery({ ...options, enabled: enabled && needed });

  const dates = JSON.stringify(answers);
  const find = useMemo(() => {
    if (!tab || !read) return null;
    const readAs = (then: Reading) =>
      buildImportRows(
        tab.rows,
        tab.headerRow,
        {
          ...tab.settings,
          dateOrder: then.order,
          // Money has one date column, so a column turned back is that one, whatever its heading was.
          turnedColumns: new Set(dateColumn && then.turnBack.length > 0 ? [dateColumn.index] : []),
          monthNames: then.monthNames,
        },
        tab.today,
        tab.currency,
      );
    return (imports: SavedImports) => findOtherWay(read, readAs, imports, { fileName: tab.fileName, dates: JSON.parse(dates) });
  }, [tab, read, dateColumn, dates]);

  const found = useMemo(() => (needed && saved && find ? find(saved) : null), [needed, saved, find]);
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
    /** Import waits: for the first look at what is in already, and for an undo. */
    wait: isLoading || undo.isPending,
    /**
     * Looked up again as the import starts. If it can't be read the import stops with nothing
     * saved: going on could count the same money twice.
     */
    check: async (): Promise<BuildResult> => {
      if (!read || !find) throw new Error('nothing to import');
      if (!needed) return read;
      return withoutRows(read, find(await queryClient.fetchQuery({ ...options, staleTime: 0 })).leaveOut);
    },
  };
}
