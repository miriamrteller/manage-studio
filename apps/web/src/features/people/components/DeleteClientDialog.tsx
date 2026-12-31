import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { PersonService, type DeleteClientResult } from '../service';

import { queryKeys } from '@/lib/queryKeys';
import { refreshClientLists } from '@/lib/clientLists';
interface DeleteClientDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  personId: string;
  personName: string;
  /** Called after the client is deleted (leave the page or close the panel). */
  onDeleted: () => void;
}

/**
 * Delete a client added by mistake. Opening the dialog checks what would go. When the
 * client has payments, orders or signed forms nothing is deleted: the dialog offers
 * "Set to Inactive" instead, so financial and legal records are kept.
 */
export function DeleteClientDialog({ open, onOpenChange, personId, personName, onDeleted }: DeleteClientDialogProps) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const [check, setCheck] = useState<DeleteClientResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // "Also delete their parent" (owner yes, 31 Dec 2026): offered only when the parent would be
  // left with nothing and could go too; never ticked for them.
  const parentTooOn = useIsReleased()('delete_parent_too');
  const [parentCanGo, setParentCanGo] = useState(false);
  const [withParent, setWithParent] = useState(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setCheck(null);
    setFailed(false);
    setParentCanGo(false);
    setWithParent(false);
    PersonService.deleteClient(personId, false)
      .then(async (result) => {
        if (!live) return;
        setCheck(result);
        if (parentTooOn && result.can_delete && result.parent_name) {
          const both = await PersonService.deleteClient(personId, false, true);
          if (live) setParentCanGo(both.can_delete);
        }
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [open, personId, parentTooOn]);

  const refreshLists = async () => {
    if (!tenant) return;
    await Promise.all([
      refreshClientLists(queryClient),
      queryClient.invalidateQueries({ queryKey: queryKeys.studentDetailPerson(tenant.id, personId) }),
    ]);
  };

  const close = () => {
    if (busy) return;
    onOpenChange(false);
  };

  const confirmDelete = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const result =
        parentCanGo && withParent
          ? await PersonService.deleteClient(personId, true, true)
          : await PersonService.deleteClient(personId, true);
      if (!result.deleted) {
        setCheck(result);
        return;
      }
      onOpenChange(false);
      onDeleted();
      // The client is gone: drop their page's cached queries instead of refetching them.
      // A refetch of the deleted person fails (406 "no rows") and was reported as an error.
      await queryClient.cancelQueries({ predicate: (query) => query.queryKey.includes(personId) });
      queryClient.removeQueries({ predicate: (query) => query.queryKey.includes(personId) });
      if (tenant) {
        void refreshClientLists(queryClient);
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const setInactive = async () => {
    if (!tenant) return;
    setBusy(true);
    setFailed(false);
    try {
      await PersonService.update(tenant, personId, { status: 'inactive' });
      await refreshLists();
      onOpenChange(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const kept = check !== null && !check.can_delete;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('pages.people.delete_client.title', { name: personName })}</DialogTitle>
          <DialogDescription>
            {check === null && !failed && t('pages.people.delete_client.checking')}
            {check?.can_delete && t('pages.people.delete_client.confirm')}
            {kept && t('pages.people.delete_client.kept')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {check?.can_delete && check.people > 1 && (
            <p className="text-sm">{t('pages.people.delete_client.family_too')}</p>
          )}
          {check?.can_delete && parentCanGo && check.parent_name && (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={withParent}
                disabled={busy}
                onChange={(e) => setWithParent(e.target.checked)}
              />
              <span>{t('pages.people.delete_client.parent_too', { parent: check.parent_name })}</span>
            </label>
          )}
          {check?.can_delete && check.shoots > 0 && (
            <p className="text-sm">{t('pages.people.delete_client.shoots_too')}</p>
          )}
          {failed && (
            <p className="text-sm text-destructive" role="alert">
              {t('common.error')}
            </p>
          )}

          <div className="flex gap-2 justify-end pt-2">
            <Button type="button" variant="outline" onClick={close} disabled={busy}>
              {t('common.cancel')}
            </Button>
            {kept ? (
              <Button type="button" variant="primary" onClick={() => void setInactive()} isLoading={busy}>
                {t('pages.people.delete_client.set_inactive')}
              </Button>
            ) : (
              <Button
                type="button"
                variant="destructive"
                onClick={() => void confirmDelete()}
                isLoading={busy}
                disabled={!check?.can_delete}
              >
                {t('pages.people.delete_client.delete_for_good')}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
