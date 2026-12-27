import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { SAVED_SHEET_MAX_BYTES } from '@shared/savedSheets';
import { useTenant } from '@/hooks/useTenant';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { queryKeys } from '@/lib/queryKeys';
import { SAVED_SHEETS_RELEASE } from './SavedSheetsList';
import { SavedSheetsService } from './savedSheetsService';

/**
 * Keep a copy of a file the studio just chose for an import, before anything is read or
 * imported, so a sheet whose import stops is kept too. Never blocks the import: on any
 * failure it returns null and the import goes on as usual.
 */
export function useSaveSheet(): (file: File, kind: string) => Promise<string | null> {
  const tenant = useTenant();
  const isReleased = useIsReleased();
  const queryClient = useQueryClient();
  return useCallback(
    async (file: File, kind: string) => {
      if (!isReleased(SAVED_SHEETS_RELEASE) || file.size > SAVED_SHEET_MAX_BYTES) return null;
      try {
        const { id } = await SavedSheetsService.save(file, kind);
        queryClient.invalidateQueries({ queryKey: queryKeys.savedSheets(tenant?.id) });
        return id;
      } catch (e) {
        console.warn('[saved-sheets] could not keep a copy', e);
        return null;
      }
    },
    [isReleased, queryClient, tenant?.id],
  );
}
