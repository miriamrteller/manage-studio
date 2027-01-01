import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Switch } from '@/components/ui/switch';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { fetchOsekPaturEmails, saveOsekPaturEmails } from './osekPaturService';
import { useOsekPaturYear } from './useOsekPatur';

/**
 * Settings > Extra features: "Emails about the osek patur limit", for osek patur studios only. The
 * stop link in the email switches this off, and this is where it goes on again.
 */
export function OsekPaturEmailsSetting() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const id = useId();
  const qc = useQueryClient();
  const { isPatur, isError: yearFailed, refetch } = useOsekPaturYear();
  const queryKey = queryKeys.osekPaturEmails(tenant?.id);
  const emails = useQuery({ queryKey, enabled: !!tenant?.id && isPatur, queryFn: () => fetchOsekPaturEmails(tenant!.id) });
  const save = useMutation({
    mutationFn: (on: boolean) => saveOsekPaturEmails(tenant!.id, on),
    onSuccess: (on) => qc.setQueryData(queryKey, on),
  });

  if (tenant && yearFailed) {
    return (
      <p role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-gray-200 p-4 text-sm text-destructive">
        {t('osek_patur.load_failed')}
        <button type="button" className="font-medium underline underline-offset-2" onClick={() => void refetch()}>
          {t('common.try_again')}
        </button>
      </p>
    );
  }
  if (!tenant || !isPatur) return null;
  return (
    <section className="space-y-2 rounded-lg border border-gray-200 p-4" aria-labelledby={`${id}-label`}>
      <div className="flex items-center justify-between gap-4">
        <label id={`${id}-label`} htmlFor={`${id}-switch`} className="font-semibold">
          {t('settings.features.osek_patur_label')}
        </label>
        <Switch
          id={`${id}-switch`}
          checked={save.isPending ? save.variables : emails.data ?? true}
          disabled={!emails.isSuccess || save.isPending}
          onCheckedChange={(on) => save.mutate(on)}
          aria-describedby={`${id}-help`}
        />
      </div>
      <p id={`${id}-help`} className="text-sm text-muted-foreground">{t('settings.features.osek_patur_what')}</p>
      {emails.isError && <p role="alert" className="text-sm text-destructive">{t('settings.features.load_failed')}</p>}
      {save.isError && <p role="alert" className="text-sm text-destructive">{t('settings.features.save_failed')}</p>}
    </section>
  );
}
