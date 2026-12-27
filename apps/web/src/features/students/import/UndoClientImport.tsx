import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { ClientImportUndoService, type UndoClientImportResult } from './clientImportUndo';

/**
 * "Undo this import" on a past client import (owner, 24 Dec 2026). Asks once, then removes the
 * clients the sheet added. Clients something has happened with since (a payment, a booking, a
 * sign-in) are kept, and the studio is told how many.
 */
export function UndoClientImport({ batchId, undoneAt }: { batchId: string; undoneAt?: string | null }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<UndoClientImportResult | null>(null);

  const undo = useMutation({
    mutationFn: () => ClientImportUndoService.undo(batchId),
    onSuccess: async (res) => {
      setAsking(false);
      setResult(res);
      await Promise.all(
        [
          queryKeys.clientImportBatches(),
          queryKeys.people(),
          queryKeys.students(),
          queryKeys.families(),
          queryKeys.jobs(),
          queryKeys.ownValues(),
          queryKeys.clientImportMatches(),
          queryKeys.importMatches(),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
    },
  });

  if (result) {
    return (
      <p className="mt-2 text-sm" role="status">
        {t('clients_import.undo_done', { count: result.removed })}
        {result.kept > 0 && ` ${t('clients_import.undo_kept', { count: result.kept })}`}
        {result.shoots_kept > 0 && ` ${t('clients_import.undo_shoots_kept', { count: result.shoots_kept })}`}
      </p>
    );
  }
  if (undoneAt) return <p className="mt-1 text-xs text-gray-500">{t('clients_import.undone')}</p>;

  return (
    <div className="mt-2 space-y-2">
      {asking ? (
        <div className="space-y-2 rounded bg-gray-50 p-2">
          <p>{t('clients_import.undo_question')}</p>
          <div className="flex gap-2">
            <Button size="sm" variant="primary" disabled={undo.isPending} onClick={() => undo.mutate()}>
              {t('clients_import.undo_confirm')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
          {t('clients_import.undo')}
        </Button>
      )}
      {undo.isError && (
        <p role="alert" className="text-sm text-destructive">
          {friendlyError(undo.error, t)}
        </p>
      )}
    </div>
  );
}
