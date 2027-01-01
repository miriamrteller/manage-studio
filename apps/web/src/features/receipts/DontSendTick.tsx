import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useIsMutating, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { SavedMark } from '@/components/ui/saved-mark';
import { queryKeys } from '@/lib/queryKeys';
import { ImportedReceiptsService } from '@/features/finance-admin/import/importedReceipts';

const DONT_SEND = ['dont-send-to-client'];

/** True while a tick is being saved anywhere on the screen. */
export function useDontSendSaving(): boolean {
  return useIsMutating({ mutationKey: DONT_SEND }) > 0;
}

/**
 * "Don't send to the client" on payments from the studio's old system, ticked until the studio
 * unticks it (owner, 29 Dec 2026). On one payment, or at the top for every one the list shows ("add
 * a check at the top to check or uncheck all imported"). Saved the moment it is pressed; nothing is
 * sent either way.
 */
export function DontSendTick({
  incomeIds,
  on,
  some = false,
  label,
  disabled = false,
}: {
  incomeIds: string[];
  on: boolean;
  /** Ticked on some of them only. */
  some?: boolean;
  label?: string;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  const [justSaved, setJustSaved] = useState(false);
  const save = useMutation({
    mutationKey: DONT_SEND,
    // The ids go in with the press, not from this render's closure: React Query swaps in a new
    // mutationFn only after the screen has updated, so a press just after a search could save the
    // list from before it (#1341).
    mutationFn: ({ ids, dontSend }: { ids: string[]; dontSend: boolean }) => ImportedReceiptsService.saveSend(ids, !dontSend),
    onSuccess: async () => {
      setJustSaved(true);
      await Promise.all(
        [queryKeys.importedIncome(), queryKeys.paymentReceipt(), queryKeys.studentDetailImportedIncome()].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
  });
  useEffect(() => {
    if (!justSaved) return;
    const timer = setTimeout(() => setJustSaved(false), 4000);
    return () => clearTimeout(timer);
  }, [justSaved]);

  const mixed = some && !on && !save.isPending;
  useEffect(() => {
    if (box.current) box.current.indeterminate = mixed;
  }, [mixed]);

  return (
    <div className="text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <label className="flex items-center gap-2" htmlFor={id}>
          <input
            ref={box}
            id={id}
            type="checkbox"
            checked={save.isPending ? save.variables?.dontSend === true : on}
            disabled={disabled || save.isPending || incomeIds.length === 0}
            onChange={(e) => save.mutate({ ids: incomeIds, dontSend: e.target.checked })}
          />
          {label ?? t('finance.dont_send.tick')}
        </label>
        <SavedMark show={justSaved && !save.isPending} />
      </div>
      {save.isError && (
        <p className="mt-1 text-xs text-destructive" role="alert">
          {t('common.saveFailed')}
        </p>
      )}
    </div>
  );
}
