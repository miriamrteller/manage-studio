import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { HEALTH_FUND_APP_INFO, healthFundOwed, type HealthFundApp } from '@shared/healthFundApps';
import { formatCurrency, localeFor } from '@shared/format';
import { currencyOf } from '@shared/currency';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useTenant } from '@/hooks/useTenant';
import queryClient from '@/lib/query-client';
import { useHealthFundAppsOn, useHealthFundSettings } from '../hooks/useHealthFundApps';
import { HEALTH_FUND_KEY, fetchUnpaidHealthFundVisits, markHealthFundPaid } from '../service';

/**
 * Finance > Owed to you: what each health fund app owes the studio (unpaid visits, and the amount
 * when the studio set the app's per-visit rate). "Mark as paid" when the app's payment arrives.
 * Kept apart from what clients owe: clients never pay for these visits.
 */
export function HealthFundOwed() {
  const { t, i18n } = useTranslation();
  const id = useId();
  const tenant = useTenant();
  const on = useHealthFundAppsOn();
  const settings = useHealthFundSettings();
  const unpaid = useQuery({
    queryKey: [...HEALTH_FUND_KEY, 'unpaid', tenant?.id],
    enabled: on && Boolean(tenant?.id),
    queryFn: () => fetchUnpaidHealthFundVisits(tenant!.id),
  });
  const mark = useMutation({
    mutationFn: (app: HealthFundApp) => markHealthFundPaid(app),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: HEALTH_FUND_KEY }),
  });

  if (!on || !unpaid.data || !settings.data) return null;
  const lines = healthFundOwed(unpaid.data, settings.data.rates);
  if (lines.length === 0) return null;
  const locale = localeFor(i18n.language);
  const currency = currencyOf(tenant?.currency);

  return (
    <section className="space-y-3" aria-labelledby={`${id}-title`} data-testid="owed-health-fund">
      <div>
        <h2 id={`${id}-title`} className="text-lg font-semibold">{t('health_fund.owed.title')}</h2>
        <p className="text-sm text-gray-600">{t('health_fund.owed.description')}</p>
      </div>
      <ul className="space-y-3">
        {lines.map((line) => (
          <li key={line.app}>
            <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="font-medium">{HEALTH_FUND_APP_INFO[line.app].appName}</p>
                <p className="text-sm text-gray-600">
                  {t('health_fund.owed.visits', { count: line.visits })}
                  {line.amountMinor != null && ` · ${formatCurrency(line.amountMinor, currency, locale)}`}
                </p>
                {line.amountMinor == null && <p className="text-xs text-gray-500">{t('health_fund.owed.no_rate')}</p>}
              </div>
              <Button size="sm" variant="secondary" isLoading={mark.isPending && mark.variables === line.app} onClick={() => mark.mutate(line.app)}>
                {t('health_fund.owed.mark_paid')}
              </Button>
            </Card>
          </li>
        ))}
      </ul>
      {mark.isSuccess && <p role="status" className="text-sm">{t('health_fund.owed.marked')}</p>}
      {mark.isError && <p role="alert" className="text-sm text-destructive">{t('health_fund.owed.error')}</p>}
    </section>
  );
}
