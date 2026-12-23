import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import queryClient from '@/lib/query-client';
import { queryKeys } from '@/lib/queryKeys';
import { appRootDomain } from '@/lib/tenantUrl';
import { goToMovedStudio } from '@/lib/movedStudio';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { changeWebAddress, isWebAddressFree, webAddressChangeUsed } from '@/features/settings/services/webAddressService';
import { isValidWebAddress } from '@shared/webAddress';


/**
 * Settings → Studio profile, "Web address" (owner, 23 Dec 2026: every choice in onboarding can
 * also be changed later). The old address keeps forwarding to the new one, so posters, QR codes,
 * old emails, lead email addresses and website forms keep working. A studio changes it once
 * (each change ties up a second name for good); before saving it shows the old and new address,
 * what changes, and that it can be changed only once, for a yes. Until the release reaches the
 * studio it shows the address read-only, as before.
 */
export function WebAddressSetting() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const id = useId();
  const released = useIsReleased()('web_address_in_settings');
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [problem, setProblem] = useState<'taken' | 'invalid' | 'used' | 'error' | null>(null);
  const [changedTo, setChangedTo] = useState<string | null>(null);
  /** The new address waiting for the studio's yes. */
  const [confirming, setConfirming] = useState<string | null>(null);

  const used = useQuery({
    queryKey: queryKeys.webAddressChangeUsed(tenant?.id),
    enabled: released && !!tenant?.id,
    queryFn: () => webAddressChangeUsed(tenant!.id),
  });

  const problemOf = (err: Error) =>
    err.message === 'invalid' ? 'invalid'
      : err.message === 'subdomain_unavailable' ? 'taken'
        : err.message === 'subdomain_change_used' ? 'used' : 'error';

  const check = useMutation({
    mutationFn: async (next: string) => {
      if (!isValidWebAddress(next)) throw new Error('invalid');
      if (!(await isWebAddressFree(next))) throw new Error('subdomain_unavailable');
      return next;
    },
    onSuccess: (next) => setConfirming(next),
    onError: (err: Error) => setProblem(problemOf(err)),
  });

  const change = useMutation({
    mutationFn: (next: string) => changeWebAddress(next),
    onSuccess: (next) => {
      setChangedTo(next);
      setConfirming(null);
      setEditing(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.tenant() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.webAddressChangeUsed() });
    },
    onError: (err: Error) => {
      setConfirming(null);
      setProblem(problemOf(err));
    },
  });

  if (!tenant) return null;
  const root = appRootDomain();
  const current = changedTo ?? tenant.subdomain;

  if (!released) {
    return (
      <div className="space-y-2">
        <label className="block text-sm font-medium" htmlFor={`${id}-subdomain`}>{t('settings.hub.subdomain')}</label>
        <input id={`${id}-subdomain`} type="text" className="form-input w-full bg-gray-50" value={tenant.subdomain} readOnly aria-readonly="true" />
        <p className="text-xs text-muted-foreground">{t('settings.hub.subdomain_readonly')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-2 min-w-0">
      <p className="text-sm font-medium">{t('settings.hub.web_address')}</p>
      <p className="text-sm break-all">
        <bdi dir="ltr">{`${current}.${root}`}</bdi>
      </p>
      {changedTo && (
        <div className="space-y-2" role="status">
          <p className="text-sm">{t('settings.hub.web_address_saved', { address: `${changedTo}.${root}` })}</p>
          <Button type="button" variant="outline" onClick={() => goToMovedStudio(changedTo)}>
            {t('settings.hub.web_address_open')}
          </Button>
        </div>
      )}
      {changedTo || used.data ? (
        !changedTo && <p className="text-sm text-muted-foreground">{t('settings.hub.web_address_used')}</p>
      ) : confirming ? (
        <div className="space-y-2 rounded-md border border-gray-200 p-3 min-w-0" role="group" aria-labelledby={`${id}-confirm`}>
          <p id={`${id}-confirm`} className="text-sm font-medium">{t('settings.hub.web_address_confirm_title')}</p>
          <p className="text-sm break-all">{t('settings.hub.web_address_confirm_from', { address: `${current}.${root}` })}</p>
          <p className="text-sm break-all font-medium">{t('settings.hub.web_address_confirm_to', { address: `${confirming}.${root}` })}</p>
          <ul className="list-disc ps-5 space-y-1 text-sm">
            <li>{t('settings.hub.web_address_confirm_new')}</li>
            <li>{t('settings.hub.web_address_confirm_forward')}</li>
            <li>{t('settings.hub.web_address_confirm_kept')}</li>
            <li>{t('settings.hub.web_address_confirm_once')}</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={change.isPending} isLoading={change.isPending} onClick={() => change.mutate(confirming)}>
              {t('settings.hub.web_address_confirm_yes')}
            </Button>
            <Button type="button" variant="outline" disabled={change.isPending} onClick={() => setConfirming(null)}>
              {t('settings.hub.web_address_confirm_back')}
            </Button>
          </div>
        </div>
      ) : !editing ? (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setValue(current);
            setProblem(null);
            setEditing(true);
          }}
        >
          {t('settings.hub.web_address_change')}
        </Button>
      ) : (
        <div className="space-y-2">
          <label className="block text-sm font-medium" htmlFor={`${id}-new`}>{t('settings.hub.web_address_new')}</label>
          <div className="flex flex-wrap items-center gap-1" dir="ltr">
            <input
              id={`${id}-new`}
              type="text"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="form-input min-w-0 flex-1"
              value={value}
              aria-describedby={`${id}-help`}
              onChange={(e) => {
                setValue(e.target.value.toLowerCase().trim());
                setProblem(null);
              }}
            />
            <span className="text-sm text-muted-foreground break-all">{`.${root}`}</span>
          </div>
          <p id={`${id}-help`} className="text-xs text-muted-foreground">{t('settings.hub.web_address_help')}</p>
          {problem && (
            <p className="text-sm text-destructive" role="alert">{t(`settings.hub.web_address_${problem}`)}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={check.isPending || value === current || !value}
              isLoading={check.isPending}
              onClick={() => check.mutate(value)}
            >
              {t('settings.hub.web_address_continue')}
            </Button>
            <Button type="button" variant="outline" onClick={() => setEditing(false)}>
              {t('settings.hub.web_address_cancel')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
