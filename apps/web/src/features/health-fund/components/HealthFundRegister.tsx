import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { HEALTH_FUND_APP_INFO, HEALTH_FUND_MIN_AGE, type HealthFundApp } from '@shared/healthFundApps';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import queryClient from '@/lib/query-client';
import { useHealthFundSettings } from '../hooks/useHealthFundApps';
import {
  HEALTH_FUND_KEY,
  addHealthFundVisit,
  fetchHealthFundVisits,
  removeHealthFundVisit,
} from '../service';

/**
 * The class register's health fund bookings for one date: people who booked this class in their
 * health fund's app. The studio adds each one by name, so the headcount is right and "Owed to
 * you" shows what each app owes. Shown only when the studio has health fund apps switched on.
 */
export function HealthFundRegister({ offeringId, date }: { offeringId: string; date: string }) {
  const { t } = useTranslation();
  const id = useId();
  const settings = useHealthFundSettings();
  const apps = settings.data?.apps ?? [];
  const key = [...HEALTH_FUND_KEY, 'visits', offeringId, date];
  const visits = useQuery({ queryKey: key, queryFn: () => fetchHealthFundVisits(offeringId, date) });
  const [adding, setAdding] = useState(false);
  const [app, setApp] = useState<HealthFundApp | ''>('');
  const [name, setName] = useState('');

  const refresh = () => queryClient.invalidateQueries({ queryKey: HEALTH_FUND_KEY });
  const add = useMutation({
    mutationFn: () => addHealthFundVisit(offeringId, date, (app || apps[0]) as HealthFundApp, name),
    onSuccess: async () => {
      setName('');
      setAdding(false);
      await refresh();
    },
  });
  const remove = useMutation({ mutationFn: removeHealthFundVisit, onSuccess: refresh });

  const list = visits.data ?? [];
  const chosen = app || apps[0] || '';

  return (
    <section className="space-y-2 border-t pt-4" aria-labelledby={`${id}-title`}>
      <h4 id={`${id}-title`} className="text-sm font-semibold">
        {t('health_fund.register.title')}
      </h4>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {list.length === 0 ? t('health_fund.register.none') : t('health_fund.register.count', { count: list.length })}
      </p>

      {list.length > 0 && (
        <ul className="space-y-2">
          {list.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2">
              <p className="text-sm">
                <span className="font-medium">{v.visitor_name}</span>{' '}
                <span className="rounded bg-muted px-1.5 py-0.5 text-xs">{HEALTH_FUND_APP_INFO[v.app].appName}</span>
                {v.paid && <span className="ms-2 text-xs text-muted-foreground">{t('health_fund.register.paid')}</span>}
              </p>
              {!v.paid && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('health_fund.register.remove_label', { name: v.visitor_name })}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(v.id)}
                >
                  {t('health_fund.register.remove')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {apps.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t('health_fund.register.no_apps')}</p>
      ) : !adding ? (
        <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
          {t('health_fund.register.add')}
        </Button>
      ) : (
        <form
          className="space-y-2 rounded-md border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) add.mutate();
          }}
        >
          <div className="flex flex-wrap gap-2">
            <label className="text-sm">
              {t('health_fund.register.app_label')}
              <Select className="mt-1" value={chosen} onChange={(e) => setApp(e.target.value as HealthFundApp)}>
                {apps.map((a) => (
                  <option key={a} value={a}>
                    {t('health_fund.app_of_fund', {
                      app: HEALTH_FUND_APP_INFO[a].appName,
                      fund: t(`health_fund.funds.${HEALTH_FUND_APP_INFO[a].fund}`),
                    })}
                  </option>
                ))}
              </Select>
            </label>
            <label className="min-w-[12rem] flex-1 text-sm">
              {t('health_fund.register.name_label')}
              <Input className="mt-1" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
            </label>
          </div>
          <p className="text-xs text-muted-foreground">{t('health_fund.register.age_note', { age: HEALTH_FUND_MIN_AGE })}</p>
          <div className="flex gap-2">
            <Button type="submit" size="sm" variant="primary" disabled={!name.trim()} isLoading={add.isPending}>
              {t('health_fund.register.save')}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>
              {t('health_fund.register.cancel')}
            </Button>
          </div>
        </form>
      )}

      {(add.isError || remove.isError) && (
        <p role="alert" aria-live="polite" className="text-sm text-destructive">
          {t('health_fund.register.error')}
        </p>
      )}
    </section>
  );
}
