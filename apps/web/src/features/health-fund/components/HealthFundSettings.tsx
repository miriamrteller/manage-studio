import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation } from '@tanstack/react-query';
import { HEALTH_FUND_APPS, HEALTH_FUND_APP_INFO, HEALTH_FUND_MIN_AGE, type HealthFundApp } from '@shared/healthFundApps';
import { amountInputFromMinor, majorToMinor } from '@shared/money';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useTenant } from '@/hooks/useTenant';
import queryClient from '@/lib/query-client';
import { useHealthFundSettings } from '../hooks/useHealthFundApps';
import { HEALTH_FUND_KEY, saveHealthFundSettings, type HealthFundSettings as Settings } from '../service';

/**
 * Classes > Health fund apps (sports and fitness studios only). The studio switches it on
 * (off to start with), ticks the apps it is on and, if it wants, what each pays per visit.
 * OpalSwift has no connection to these apps: bookings are noted on the class register.
 */
export function HealthFundSettings() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const id = useId();
  const settings = useHealthFundSettings();
  // The apps ticked and what each pays: as saved, until they are changed here.
  const [edited, setEdited] = useState<{ apps?: HealthFundApp[]; rates?: Partial<Record<HealthFundApp, string>> }>({});
  const apps = edited.apps ?? settings.data?.apps ?? [];
  const rates: Partial<Record<HealthFundApp, string>> = {
    ...Object.fromEntries(HEALTH_FUND_APPS.map((a) => [a, amountInputFromMinor(settings.data?.rates[a])])),
    ...edited.rates,
  };

  const save = useMutation({
    mutationFn: (values: Settings) => saveHealthFundSettings(tenant!.id, values),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: HEALTH_FUND_KEY }),
  });

  if (!tenant || !settings.data) return null;
  const on = settings.data.enabled;

  const parsedRates = (): Settings['rates'] | null => {
    const out: Settings['rates'] = {};
    for (const app of apps) {
      const text = (rates[app] ?? '').trim();
      if (!text) continue;
      const n = Number(text);
      if (!Number.isFinite(n) || n <= 0) return null;
      out[app] = majorToMinor(n);
    }
    return out;
  };
  const ratesValid = parsedRates() !== null;
  const toggleApp = (app: HealthFundApp, checked: boolean) =>
    setEdited((e) => ({ ...e, apps: checked ? [...apps.filter((a) => a !== app), app] : apps.filter((a) => a !== app) }));

  return (
    <div className="space-y-8">
      <section className="space-y-2" aria-labelledby={`${id}-title`}>
        <h2 id={`${id}-title`} className="text-lg font-semibold text-foreground">
          {t('health_fund.settings.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('health_fund.settings.intro', { age: HEALTH_FUND_MIN_AGE })}</p>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={on}
            disabled={save.isPending}
            onChange={(e) => save.mutate({ ...settings.data!, enabled: e.target.checked })}
          />
          <span>{t('health_fund.settings.switch')}</span>
        </label>
        {!on && <p className="text-xs text-muted-foreground">{t('health_fund.settings.off_hint')}</p>}
      </section>

      {on && (
        <section className="space-y-3" aria-labelledby={`${id}-apps`}>
          <h3 id={`${id}-apps`} className="text-base font-semibold text-foreground">
            {t('health_fund.settings.apps_title')}
          </h3>
          <p className="text-xs text-muted-foreground">{t('health_fund.settings.rate_hint')}</p>
          <ul className="space-y-3">
            {HEALTH_FUND_APPS.map((app) => {
              const info = HEALTH_FUND_APP_INFO[app];
              const ticked = apps.includes(app);
              return (
                <li key={app} className="space-y-2 rounded-md border p-3">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={ticked} onChange={(e) => toggleApp(app, e.target.checked)} />
                    <span className="font-medium">
                      {t('health_fund.app_of_fund', { app: info.appName, fund: t(`health_fund.funds.${info.fund}`) })}
                    </span>
                  </label>
                  <a
                    href={info.infoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ms-6 inline-block text-xs text-primary underline"
                  >
                    {t('health_fund.settings.how_to_join', { fund: t(`health_fund.funds.${info.fund}`) })}
                  </a>
                  {ticked && (
                    <div className="ms-6 space-y-1">
                      <label htmlFor={`${id}-rate-${app}`} className="text-xs font-medium">
                        {t('health_fund.settings.rate_label')}
                      </label>
                      <Input
                        id={`${id}-rate-${app}`}
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="0.01"
                        className="max-w-32"
                        value={rates[app] ?? ''}
                        onChange={(e) => setEdited((x) => ({ ...x, rates: { ...x.rates, [app]: e.target.value } }))}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!ratesValid}
            isLoading={save.isPending}
            onClick={() => {
              const r = parsedRates();
              if (r) save.mutate({ enabled: true, apps, rates: r }, { onSuccess: () => setEdited({}) });
            }}
          >
            {t('health_fund.settings.save')}
          </Button>
          {save.isSuccess && <p role="status" className="text-sm">{t('health_fund.settings.saved')}</p>}
        </section>
      )}

      {save.isError && (
        <p role="alert" aria-live="polite" className="text-sm text-destructive">
          {t('health_fund.settings.error')}
        </p>
      )}
    </div>
  );
}
