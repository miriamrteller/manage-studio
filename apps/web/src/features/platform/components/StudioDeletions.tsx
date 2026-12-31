import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { PhoneList } from '@/components/shared/table';
import { Button } from '@/components/ui/button';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import {
  fetchStudioDeletions,
  retryStudioDeletion,
  setStudioDeletionKeep,
  setStudioDeletionOn,
  studioCopyLink,
  studioCopyOpened,
  studioCopyTestAgain,
  studioNothingPaid,
  type DeletionStudio,
} from '@/features/platform/services/studioDeletionService';
import { formatDate, localeFor } from '@shared/format';
import { deletionSchedule } from '@shared/studioDeletion';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';

/**
 * Platform → Billing, "Due to be deleted" (owner, 31 Dec 2026): every studio that stopped paying,
 * the day it closes, what has been sent, and why one is held; Keep (never delete), Try again for a
 * held studio, "I checked: nothing was paid" for one held for a payment, the encrypted copy for HQ, the off switch, and the studios deleted (no names).
 */
/** One save at a time: a second press while the first is saving does nothing. */
function useOnePress() {
  const busy = useRef(false);
  return (start: (done: () => void) => void) => {
    if (busy.current) return;
    busy.current = true;
    start(() => { busy.current = false; });
  };
}

export function StudioDeletions() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: queryKeys.platformStudioDeletions(), queryFn: fetchStudioDeletions });
  const [error, setError] = useState<string | null>(null);
  const press = useOnePress();
  const refresh = () => qc.invalidateQueries({ queryKey: queryKeys.platformStudioDeletions() });
  const toggle = useMutation({
    mutationFn: (on: boolean) => setStudioDeletionOn(on),
    onSuccess: refresh,
    onError: (e) => setError(friendlyError(e, t)),
  });
  const copyTestAgain = useMutation({ mutationFn: studioCopyTestAgain, onSuccess: refresh, onError: (e) => setError(friendlyError(e, t)) });
  const copyOpened = useMutation({ mutationFn: studioCopyOpened, onSuccess: refresh, onError: (e) => setError(friendlyError(e, t)) });

  return (
    <section className="space-y-4" aria-labelledby="studio-deletions-title">
      <h2 id="studio-deletions-title" className="text-lg font-semibold">{t('platform_billing.deletion_title')}</h2>
      <p className="text-sm text-muted-foreground">{t('platform_billing.deletion_intro')}</p>
      {list.isPending && <p role="status" className="text-sm">{t('common.loading')}</p>}
      {list.isError && (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-destructive">{t('platform_billing.deletion_load_failed')}</p>
          <Button type="button" variant="outline" onClick={() => void list.refetch()}>{t('common.try_again')}</Button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {list.isSuccess && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm" role="status">{t(list.data.switched_on ? 'platform_billing.deletion_on' : 'platform_billing.deletion_off')}</p>
            <Button type="button" variant="outline" isLoading={toggle.isPending} disabled={toggle.isPending} onClick={() => press((done) => toggle.mutate(!list.data.switched_on, { onSettled: done }))}>
              {t(list.data.switched_on ? 'platform_billing.deletion_switch_off' : 'platform_billing.deletion_switch_on')}
            </Button>
          </div>
          {list.data.copy_opened_at ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-muted-foreground">
                {t('platform_billing.deletion_copy_opened_on', { date: formatDate(list.data.copy_opened_at, localeFor(i18n.language), { timeZone: STUDIO_TIME_ZONE }) })}
              </p>
              <Button type="button" variant="outline" isLoading={copyTestAgain.isPending} disabled={copyTestAgain.isPending} onClick={() => press((done) => copyTestAgain.mutate(undefined, { onSettled: done }))}>
                {t('platform_billing.deletion_copy_test_again')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm font-medium">{t('platform_billing.deletion_copy_waiting')}</p>
              <Button type="button" variant="outline" isLoading={copyOpened.isPending} disabled={copyOpened.isPending} onClick={() => press((done) => copyOpened.mutate(undefined, { onSettled: done }))}>
                {t('platform_billing.deletion_copy_opened')}
              </Button>
            </div>
          )}
          {list.data.studios.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('platform_billing.deletion_none')}</p>
          ) : (
            <PhoneList className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    {(['studio', 'closes', 'sent', 'state', 'actions'] as const).map((c) => (
                      <th key={c} scope="col" className="py-2 pe-4 text-start">
                        {c === 'actions' ? <span className="sr-only">{t('platform_billing.deletion_col_actions')}</span> : t(`platform_billing.deletion_col_${c}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {list.data.studios.map((s) => <Row key={s.tenant_id} studio={s} onChanged={refresh} onError={setError} />)}
                </tbody>
              </table>
            </PhoneList>
          )}
          {list.data.kept.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {t('platform_billing.deletion_kept', { names: list.data.kept.map((k) => k.name).join(', ') })}
            </p>
          )}
          {list.data.deleted.length > 0 && (
            <p className="text-sm text-muted-foreground">{t('platform_billing.deletion_deleted', { count: list.data.deleted.length })}</p>
          )}
        </>
      )}
    </section>
  );
}

function Row({ studio: s, onChanged, onError }: { studio: DeletionStudio; onChanged: () => void; onError: (m: string) => void }) {
  const { t, i18n } = useTranslation();
  const locale = localeFor(i18n.language);
  const day = (iso: string) => formatDate(iso, locale, { timeZone: STUDIO_TIME_ZONE });
  // No closing day while nothing can close yet.
  const closes = s.hold !== 'copy_not_opened' && s.stopped_at && s.reason ? deletionSchedule(Date.parse(s.stopped_at), s.reason, s.paid_before).closesAt : null;
  const sent = (['email1', 'email2', 'email3', 'email4'] as const).filter((e) => s.sent[e]);
  const copy = [...s.files].reverse().find((f) => f.copy_checked);
  const keep = useMutation({ mutationFn: () => setStudioDeletionKeep(s.tenant_id, true), onSuccess: onChanged, onError: (e) => onError(friendlyError(e, t)) });
  const retry = useMutation({ mutationFn: () => retryStudioDeletion(s.tenant_id), onSuccess: onChanged, onError: (e) => onError(friendlyError(e, t)) });
  const nothingPaid = useMutation({ mutationFn: () => studioNothingPaid(s.tenant_id), onSuccess: onChanged, onError: (e) => onError(friendlyError(e, t)) });
  const openCopy = useMutation({
    mutationFn: () => studioCopyLink(copy?.id ?? ''),
    onSuccess: (url) => window.location.assign(url),
    onError: (e) => onError(friendlyError(e, t)),
  });
  const press = useOnePress();
  const state = s.hold ? t(`platform_billing.deletion_hold_${s.hold}`) : s.closed_at ? t('platform_billing.deletion_closed') : t('platform_billing.deletion_on_its_way');
  return (
    <tr className="border-b border-border align-top">
      <td className="py-2 pe-4"><bdi>{s.name}</bdi></td>
      <td className="py-2 pe-4">{closes ? day(closes) : '—'}</td>
      <td className="py-2 pe-4">{sent.length ? sent.map((e) => t(`platform_billing.deletion_${e}`)).join(', ') : '—'}</td>
      <td className="py-2 pe-4">{state}</td>
      <td className="py-2 pe-4">
        <div className="flex flex-wrap gap-2">
          {s.hold !== 'kept' && (
            <Button type="button" size="sm" variant="outline" isLoading={keep.isPending} disabled={keep.isPending} onClick={() => press((done) => keep.mutate(undefined, { onSettled: done }))}>
              {t('platform_billing.deletion_keep')}
            </Button>
          )}
          {s.hold === 'not_delivered' && !s.closed_at && (
            <Button type="button" size="sm" variant="outline" isLoading={retry.isPending} disabled={retry.isPending} onClick={() => press((done) => retry.mutate(undefined, { onSettled: done }))}>
              {t('platform_billing.deletion_retry')}
            </Button>
          )}
          {s.hold === 'payment_waiting' && (
            <Button type="button" size="sm" variant="outline" isLoading={nothingPaid.isPending} disabled={nothingPaid.isPending} onClick={() => press((done) => nothingPaid.mutate(undefined, { onSettled: done }))}>
              {t('platform_billing.deletion_nothing_paid')}
            </Button>
          )}
          {copy && (
            <Button type="button" size="sm" variant="outline" isLoading={openCopy.isPending} disabled={openCopy.isPending} onClick={() => press((done) => openCopy.mutate(undefined, { onSettled: done }))}>
              {t('platform_billing.deletion_copy')}
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
}
