import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { SavedMark } from '@/components/ui/saved-mark';
import { fetchSetupCallChoices, saveSetupCall } from '@/features/platform/services/founderService';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { packageNameIn } from '@shared/bookingTexts';
import { formatCurrency } from '@shared/format';
import { languageOf } from '@shared/i18n/languages';

/**
 * Platform → Billing, "Set-up call" (owner, 29 Dec 2026): which of HQ's booking packages new studios
 * are offered in their set-up steps. The package itself, its price, times and video link, is an
 * ordinary one in HQ. Saved as soon as it is picked.
 */
export function SetupCallSettings() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const choices = useQuery({ queryKey: queryKeys.platformSetupCall(), queryFn: fetchSetupCallChoices });
  const save = useMutation({
    mutationFn: (id: string) => saveSetupCall(id || null),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.platformSetupCall() }),
        qc.invalidateQueries({ queryKey: queryKeys.platformFounderOffer() }),
        qc.invalidateQueries({ queryKey: queryKeys.platformFounderPlaces() }),
      ]);
    },
  });
  const list = choices.data ?? [];
  const chosen = save.isPending ? save.variables : list.find((c) => c.chosen)?.offering_id ?? '';
  return (
    <section className="space-y-3 max-w-lg" aria-labelledby="setup-call-title">
      <h2 id="setup-call-title" className="text-lg font-semibold">{t('platform_billing.call_title')}</h2>
      {choices.isError && <p role="alert" className="text-sm text-destructive">{t('platform_billing.call_load_failed')}</p>}
      {choices.isSuccess && list.length === 0 && <p className="text-sm">{t('platform_billing.call_no_packages')}</p>}
      {list.length > 0 && (
        <div className="space-y-1">
          <label className="block text-sm font-medium" htmlFor="setup-call-package">{t('platform_billing.call_label')}</label>
          <div className="flex items-center gap-2">
            <select
              id="setup-call-package"
              className="w-full rounded border border-border bg-background px-3 py-2"
              value={chosen}
              disabled={save.isPending}
              onChange={(e) => save.mutate(e.target.value)}
            >
              <option value="">{t('platform_billing.call_none')}</option>
              {list.map((c) => (
                <option key={c.offering_id} value={c.offering_id}>
                  {packageNameIn(c, languageOf(i18n.language, 'en'))} · {formatCurrency(c.price_minor, c.currency, i18n.language)}
                </option>
              ))}
            </select>
            <SavedMark show={save.isSuccess} />
          </div>
        </div>
      )}
      {save.isError && <p role="alert" className="text-sm text-destructive">{friendlyError(save.error, t)}</p>}
      <p className="text-sm text-muted-foreground">{t('platform_billing.call_hint')}</p>
    </section>
  );
}
