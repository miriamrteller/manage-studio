import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { isDevSite } from '@/lib/devStudioPicker';
import { useTenant } from '@/hooks/useTenant';
import { functionInvokeErrorMessage, parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import { friendlyError } from '@/lib/userError';
import { queryKeys } from '@/lib/queryKeys';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';
import { formatCalendarDay, formatCurrency, formatDate, localeFor } from '@shared/format';
import {
  firstPaymentAgorot,
  PLAN_INTERVALS,
  PLAN_PRICE_AGOROT,
  PLAN_YEARLY_PER_MONTH_AGOROT,
  PLATFORM_PRICES_LIVE,
  planPaymentAgorot,
  SETUP_FEE_AGOROT,
  type PlanInterval,
} from '@shared/platformPlan';

/**
 * Settings → Payments, top: "Your OpalSwift plan" (owner, 23 Dec 2026). The studio picks Yearly
 * or Monthly (and the set-up on Monthly), sees exactly what it pays and when it renews, and pays
 * on a page of OpalSwift's own account; the first payment saves the card. Afterwards it shows the
 * plan, the card and the next payment, with Cancel plan / Keep my plan.
 *
 * Shown on the dev website, and on the live site only once prices are live and the studio has a
 * trial end date or a plan: studios with neither (the studios OpalSwift set up itself) never see it.
 */
export type MyStudioSubscription = {
  sub_status: string | null;
  trial_ends_at: string | null;
  card_last4: string | null;
  card_expiry: string | null;
  next_charge_on: string | null;
  last_payment_status: string | null;
  last_payment_agorot: number | null;
  billing_interval: PlanInterval | null;
  setup_included: boolean | null;
  cancel_at_period_end: boolean | null;
  paid_through: string | null;
  monthly_amount_agorot: number | null;
  has_subscription: boolean | null;
};

function returnState(): 'done' | 'cancelled' | null {
  try {
    const v = new URLSearchParams(window.location.search).get('plan_card');
    return v === 'done' || v === 'cancelled' ? v : null;
  } catch {
    return null;
  }
}

/** Whether a studio sees its plan section (see the comment above). */
export function showsPlatformPlan(s: MyStudioSubscription | null | undefined, devSite: boolean): boolean {
  if (devSite) return true;
  return PLATFORM_PRICES_LIVE && !!s && (!!s.trial_ends_at || !!s.has_subscription);
}

export function PlatformPlanSection() {
  const tenant = useTenant();
  const devSite = isDevSite();
  const [returned] = useState(returnState);
  // Back from the payment page: the notice may land a few seconds later, so ask again for a minute.
  const [polls, setPolls] = useState(returned === 'done' ? 12 : 0);

  const sub = useQuery({
    queryKey: queryKeys.myStudioSubscription(tenant?.id),
    enabled: !!tenant?.id && (devSite || PLATFORM_PRICES_LIVE),
    queryFn: async (): Promise<MyStudioSubscription | null> => {
      const { data, error } = await supabase.rpc('my_studio_subscription');
      if (error) throw error;
      return ((data as MyStudioSubscription[] | null) ?? [])[0] ?? null;
    },
    refetchInterval: polls > 0 ? 5000 : false,
  });

  const s = sub.data;
  const settled = s?.last_payment_status === 'succeeded' || s?.last_payment_status === 'failed';
  useEffect(() => {
    if (polls <= 0) return;
    if (settled) {
      setPolls(0);
      return;
    }
    const id = window.setTimeout(() => setPolls((n) => n - 1), 5000);
    return () => window.clearTimeout(id);
  }, [polls, settled]);

  if (!showsPlatformPlan(s, devSite)) return null;
  return (
    <section className="space-y-4 max-w-lg rounded-lg border border-gray-200 p-4" aria-labelledby="platform-plan-title">
      <PlanTitle />
      {s?.card_last4 ? <CurrentPlan s={s} /> : <ChoosePlan s={s ?? null} returned={returned} />}
    </section>
  );
}

function PlanTitle() {
  const { t } = useTranslation();
  return (
    <div className="space-y-1">
      <h2 id="platform-plan-title" className="text-lg font-semibold text-foreground">{t('settings.platform_plan.title')}</h2>
      <p className="text-sm text-muted-foreground">{t('settings.platform_plan.hint')}</p>
    </div>
  );
}

function useFormat() {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  return {
    money: (agorot: number) => formatCurrency(agorot, 'ILS', lang),
    day: (d: string) => formatCalendarDay(d.slice(0, 10), localeFor(lang)),
    moment: (iso: string) => formatDate(iso, localeFor(lang), { timeZone: STUDIO_TIME_ZONE }),
  };
}

function ChoosePlan({ s, returned }: { s: MyStudioSubscription | null; returned: 'done' | 'cancelled' | null }) {
  const { t } = useTranslation();
  const f = useFormat();
  const [interval, setBill] = useState<PlanInterval>('year');
  const [withSetup, setWithSetup] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trialEnds = s?.trial_ends_at && Date.parse(s.trial_ends_at) > Date.now() ? s.trial_ends_at : null;
  const override = s?.monthly_amount_agorot ?? null;
  const pay = firstPaymentAgorot(interval, withSetup, { overrideAgorot: override });

  const start = useMutation({
    mutationFn: async () => {
      const { data, error: invokeError } = await supabase.functions.invoke('platform-billing-card', {
        body: { interval, with_setup: interval === 'month' && withSetup },
      });
      const body = await parseFunctionInvokeBody(data, invokeError);
      if (body?.ok === true && typeof body.url === 'string') return body.url as string;
      if (body?.code === 'already_paid') throw new Error(t('settings.platform_plan.already_paid'));
      if (body?.code === 'not_set_up') throw new Error(t('settings.platform_plan.not_set_up'));
      throw new Error(functionInvokeErrorMessage(invokeError, body, t('settings.platform_plan.start_failed')));
    },
    onSuccess: (url) => window.location.assign(url),
    onError: (err: Error) => setError(friendlyError(err, t)),
  });

  const status = (() => {
    if (returned === 'cancelled') return t('settings.platform_plan.left_page');
    if (s?.last_payment_status === 'pending' && returned === 'done') return t('settings.platform_plan.checking');
    if (s?.last_payment_status === 'failed' && returned === 'done') return t('settings.platform_plan.failed');
    return null;
  })();

  return (
    <>
      {trialEnds && <p className="text-sm">{t('settings.platform_plan.trial_until', { date: f.moment(trialEnds) })}</p>}
      <div role="group" aria-label={t('settings.platform_plan.billing')} className="inline-flex rounded-full border border-gray-300 p-1">
        {PLAN_INTERVALS.map((i) => (
          <button
            key={i}
            type="button"
            aria-pressed={interval === i}
            onClick={() => setBill(i)}
            className={`rounded-full px-4 py-1 text-sm ${interval === i ? 'bg-primary text-primary-foreground' : 'text-foreground'}`}
          >
            {t(`settings.platform_plan.${i === 'year' ? 'yearly' : 'monthly'}`)}
          </button>
        ))}
      </div>
      {interval === 'year' ? (
        <div className="space-y-1">
          <p className="text-2xl font-semibold">{t('settings.platform_plan.per_month', { price: f.money(PLAN_YEARLY_PER_MONTH_AGOROT) })}</p>
          <p className="text-sm text-muted-foreground">{t('settings.platform_plan.billed_yearly', { total: f.money(PLAN_PRICE_AGOROT.year) })}</p>
          <p className="text-sm">{t('settings.platform_plan.setup_included')}</p>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-2xl font-semibold">{t('settings.platform_plan.per_month', { price: f.money(PLAN_PRICE_AGOROT.month) })}</p>
          <p className="text-sm text-muted-foreground">{t('settings.platform_plan.billed_monthly')}</p>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={withSetup} onChange={(e) => setWithSetup(e.target.checked)} />
            <span>{t('settings.platform_plan.setup_option', { price: f.money(SETUP_FEE_AGOROT) })}</span>
          </label>
        </div>
      )}
      {!PLATFORM_PRICES_LIVE && <p className="text-xs text-muted-foreground">{t('settings.platform_plan.test_amounts')}</p>}
      {status && <p className="text-sm text-muted-foreground" role="status">{status}</p>}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <div className="space-y-1">
        <Button
          type="button"
          disabled={start.isPending}
          isLoading={start.isPending}
          onClick={() => {
            setError(null);
            start.mutate();
          }}
        >
          {t('settings.platform_plan.pay', { amount: f.money(pay) })}
        </Button>
        <p className="text-sm text-muted-foreground">
          {trialEnds
            ? t(`settings.platform_plan.starts_${interval}`, { date: f.moment(trialEnds) })
            : t(`settings.platform_plan.renews_${interval}`)}
        </p>
      </div>
    </>
  );
}

function CurrentPlan({ s }: { s: MyStudioSubscription }) {
  const { t } = useTranslation();
  const f = useFormat();
  const qc = useQueryClient();
  const tenant = useTenant();
  const interval: PlanInterval = s.billing_interval === 'year' ? 'year' : 'month';
  const [error, setError] = useState<string | null>(null);

  const cancel = useMutation({
    mutationFn: async (value: boolean) => {
      const { error: rpcError } = await supabase.rpc('set_my_plan_cancelled', { p_cancel: value });
      if (rpcError) throw rpcError;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.myStudioSubscription(tenant?.id) }),
    onError: (err: Error) => setError(friendlyError(err, t)),
  });

  const next = planPaymentAgorot(interval, { overrideAgorot: s.monthly_amount_agorot });
  const cancelled = !!s.cancel_at_period_end;
  return (
    <>
      <p className="text-sm font-medium">{t(`settings.platform_plan.current_${interval}`)}</p>
      {s.setup_included && <p className="text-sm text-muted-foreground">{t('settings.platform_plan.setup_booked')}</p>}
      <p className="text-sm" role="status">
        {t('settings.platform_plan.card_on_file', { last4: s.card_last4 ?? '', expiry: s.card_expiry ?? '' })}
      </p>
      {s.next_charge_on && (
        <p className="text-sm">
          {cancelled
            ? t('settings.platform_plan.cancelled_until', { date: f.day(s.next_charge_on) })
            : t('settings.platform_plan.next_payment', { amount: f.money(next), date: f.day(s.next_charge_on) })}
        </p>
      )}
      {!cancelled && <p className="text-sm text-muted-foreground">{t(`settings.platform_plan.renews_${interval}`)}</p>}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <Button
        type="button"
        variant={cancelled ? 'primary' : 'outline'}
        disabled={cancel.isPending}
        isLoading={cancel.isPending}
        onClick={() => {
          setError(null);
          cancel.mutate(!cancelled);
        }}
      >
        {cancelled ? t('settings.platform_plan.keep') : t('settings.platform_plan.cancel')}
      </Button>
    </>
  );
}
