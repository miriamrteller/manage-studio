import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import {
  buySetupLater,
  fetchMyPrivateOffer,
  fetchMyStudioSubscription,
  setPlanCancelled,
  setPlanInterval,
  startCardChange,
  startPlanPayment,
  type MyStudioSubscription,
} from '@/services/platformPlan';
import { Link } from 'react-router-dom';
import { HelpChoice, HelpPartsLater, type HelpChoiceValue } from '@/features/settings/components/PlatformHelpChoice';
import { PrivateCodeBox } from '@/features/settings/components/PrivateCodeBox';
import { isDevSite } from '@/lib/devStudioPicker';
import { useTenant } from '@/hooks/useTenant';
import { FEATURES } from '@shared/index';
import { functionInvokeErrorMessage } from '@/lib/parseFunctionInvokeError';
import { friendlyError } from '@/lib/userError';
import { queryKeys } from '@/lib/queryKeys';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';
import { formatCalendarDay, formatCurrency, formatDate, localeFor } from '@shared/format';
import {
  firstPaymentAgorot,
  FOUNDING_ANNUAL_AGOROT,
  FOUNDING_ANNUAL_PER_MONTH_AGOROT,
  joiningPriceRuns,
  launchOfferOverrideAgorot,
  savedPlanCharge,
  PLAN_INTERVALS,
  PLAN_PRICE_AGOROT,
  PLAN_YEARLY_PER_MONTH_AGOROT,
  parseHelpParts,
  PLATFORM_PRICES_LIVE,
  platformPlanOpen,
  planPaymentAgorot,
  SETUP_FEE_AGOROT,
  SETUP_FOR_SALE,
  setupChargeAgorot,
  studioJoiningPrice,
  type PlanInterval,
} from '@shared/platformPlan';
import { studioDate } from '@shared/studioTime';

/**
 * Settings → Payments, top: "Your OpalSwift plan" (owner, 23 Dec 2026). The studio picks Yearly
 * or Monthly (and the set-up on Monthly), sees exactly what it pays and when it renews, and pays
 * on a page of OpalSwift's own account; the first payment saves the card. Afterwards it shows the
 * plan, the card and the next payment, with Cancel plan / Keep my plan.
 *
 * Shown on the dev website, and on the live site only once prices are live and the studio has a
 * trial end date or a plan: studios with neither (the studios OpalSwift set up itself) never see it.
 */
export type { MyStudioSubscription };

function returnState(): 'done' | 'cancelled' | 'changed' | null {
  try {
    const v = new URLSearchParams(window.location.search).get('plan_card');
    return v === 'done' || v === 'cancelled' || v === 'changed' ? v : null;
  } catch {
    return null;
  }
}

/** Whether a studio sees its plan section (see the comment above). */
export function showsPlatformPlan(
  s: MyStudioSubscription | null | undefined,
  devSite: boolean,
  planTest = false,
): boolean {
  if (devSite) return true;
  return platformPlanOpen(planTest) && !!s && (!!s.trial_ends_at || !!s.has_subscription);
}

/**
 * Whether this studio sees "Your OpalSwift plan" (the Your plan tab and menu line too). The same
 * query as the section, so the menu and the page always agree.
 */
export function useShowsPlatformPlan(isStudioAdmin = true): boolean {
  const tenant = useTenant();
  const devSite = isDevSite();
  const planTest = tenant?.enabled_features?.includes(FEATURES.platform.planTest) ?? false;
  const sub = useQuery({
    queryKey: queryKeys.myStudioSubscription(tenant?.id),
    enabled: isStudioAdmin && !!tenant?.id && (devSite || platformPlanOpen(planTest)),
    queryFn: fetchMyStudioSubscription,
  });
  return isStudioAdmin && !!tenant?.id && showsPlatformPlan(sub.data, devSite, planTest);
}

export function PlatformPlanSection() {
  const tenant = useTenant();
  const devSite = isDevSite();
  // Before launch, the platform owner can show the plan to one test studio (₪1 test charges).
  const planTest = tenant?.enabled_features?.includes(FEATURES.platform.planTest) ?? false;
  const [returned] = useState(returnState);
  // Back from the payment page: the notice may land a few seconds later, so ask again for a minute.
  const [polls, setPolls] = useState(returned === 'done' || returned === 'changed' ? 12 : 0);

  const sub = useQuery({
    queryKey: queryKeys.myStudioSubscription(tenant?.id),
    enabled: !!tenant?.id && (devSite || platformPlanOpen(planTest)),
    queryFn: fetchMyStudioSubscription,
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

  if (!showsPlatformPlan(s, devSite, planTest)) return null;
  return (
    <section className="space-y-4 max-w-lg rounded-lg border border-gray-200 p-4" aria-labelledby="platform-plan-title">
      <PlanTitle />
      {s?.card_last4 ? <CurrentPlan s={s} returned={returned} /> : <ChoosePlan s={s ?? null} returned={returned} />}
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

/** Money and dates for the plan screens, in the admin's language. */
export function useFormat() {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  return {
    money: (agorot: number) => formatCurrency(agorot, 'ILS', lang),
    day: (d: string) => formatCalendarDay(d.slice(0, 10), localeFor(lang)),
    moment: (iso: string) => formatDate(iso, localeFor(lang), { timeZone: STUDIO_TIME_ZONE }),
  };
}

function ChoosePlan({ s, returned }: { s: MyStudioSubscription | null; returned: ReturnType<typeof returnState> }) {
  const { t } = useTranslation();
  const f = useFormat();
  const tenant = useTenant();
  const [chosen, setBill] = useState<PlanInterval>('year');
  const firstPlan = !s?.had_plan_before;
  const privateOffer = useQuery({
    queryKey: queryKeys.myPrivateOffer(tenant?.id),
    enabled: !!tenant?.id && firstPlan,
    queryFn: fetchMyPrivateOffer,
  });
  const held = privateOffer.data ?? null;
  // The January launch offer: monthly for 3 months, or founding annual. Same amount "Pay" charges.
  const joining = studioJoiningPrice({
    today: studioDate(),
    trialEndsAt: s?.trial_ends_at ?? null,
    hadPlanBefore: !!s?.had_plan_before,
    monthlyAmountAgorot: s?.monthly_amount_agorot ?? null,
    joiningPriceUntil: s?.joining_price_until ?? null,
    privateMonthlyAgorot: held?.monthly_agorot ?? null,
  });
  const offer = held && joining?.monthlyAgorot === held.monthly_agorot ? held : null;
  const [privateSetup, setPrivateSetup] = useState(false);
  // A private offer is monthly only; the public launch offer has a yearly price too.
  const interval: PlanInterval = offer ? 'month' : chosen;
  const [help, setHelp] = useState<HelpChoiceValue>({ kind: 'none', parts: [] });
  const withPrivateSetup = privateSetup && offer?.setup_agorot != null;
  const withSetup = help.kind === 'full' || withPrivateSetup;
  const helpParts = help.kind === 'part' ? help.parts : [];
  const [error, setError] = useState<string | null>(null);

  const trialEnds = s?.trial_ends_at && Date.parse(s.trial_ends_at) > Date.now() ? s.trial_ends_at : null;
  const override = launchOfferOverrideAgorot(interval, joining) ?? (s?.joining_price_until ? null : s?.monthly_amount_agorot ?? null);
  const pay = firstPaymentAgorot(interval, withSetup, {
    overrideAgorot: override,
    helpParts,
    setupOverrideAgorot: withPrivateSetup ? offer?.setup_agorot : null,
  });

  const start = useMutation({
    mutationFn: async () => {
      const { body, error: invokeError } = await startPlanPayment({ interval, withSetup, helpParts });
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

  // Never show the public price for a moment to a studio that holds a private one.
  if (privateOffer.isLoading) return <p className="text-sm text-muted-foreground" role="status">{t('common.loading')}</p>;
  return (
    <>
      {trialEnds && <p className="text-sm">{t('settings.platform_plan.trial_until', { date: f.moment(trialEnds) })}</p>}
      {offer ? (
        <div className="space-y-1">
          <p><span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">{t('settings.platform_plan.private_tag')}</span></p>
          <p className="text-sm text-muted-foreground">{t('settings.platform_plan.joining_normal', { price: f.money(PLAN_PRICE_AGOROT.month) })}</p>
          <p className="text-2xl font-semibold">{t('settings.platform_plan.per_month', { price: f.money(offer.monthly_agorot) })}</p>
          <p className="text-sm">{t('settings.platform_plan.private_first_months')}</p>
          <p className="text-sm text-muted-foreground">{t('settings.platform_plan.final_price')}</p>
          <p className="text-sm text-muted-foreground">{t('settings.platform_plan.private_after', { normal: f.money(PLAN_PRICE_AGOROT.month) })}</p>
        </div>
      ) : (<>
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
      {joining ? (
        <div className="space-y-1">
          <p><span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">{t(interval === 'year' ? 'settings.platform_plan.founding_tag' : 'settings.platform_plan.joining_tag')}</span></p>
          {interval === 'year' ? (
            <>
              <p className="text-sm text-muted-foreground">{t('settings.platform_plan.founding_normal', { price: f.money(PLAN_PRICE_AGOROT.year) })}</p>
              <p className="text-2xl font-semibold">{t('settings.platform_plan.per_month', { price: f.money(FOUNDING_ANNUAL_PER_MONTH_AGOROT) })}</p>
              <p className="text-sm">{t('settings.platform_plan.founding_first_year', { total: f.money(FOUNDING_ANNUAL_AGOROT) })}</p>
              <p className="text-sm text-muted-foreground">{t('settings.platform_plan.final_price')}</p>
              <p className="text-sm text-muted-foreground">{t('settings.platform_plan.founding_after', { price: f.money(PLAN_PRICE_AGOROT.year) })}</p>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">{t('settings.platform_plan.joining_normal', { price: f.money(PLAN_PRICE_AGOROT.month) })}</p>
              <p className="text-2xl font-semibold">{t('settings.platform_plan.per_month', { price: f.money(joining.monthlyAgorot) })}</p>
              <p className="text-sm">{t('settings.platform_plan.joining_first_months')}</p>
              <p className="text-sm text-muted-foreground">{t('settings.platform_plan.final_price')}</p>
              <p className="text-sm text-muted-foreground">{t('settings.platform_plan.joining_after')}</p>
            </>
          )}
        </div>
      ) : interval === 'year' ? (
        <div className="space-y-1">
          <p className="text-2xl font-semibold">{t('settings.platform_plan.per_month', { price: f.money(PLAN_YEARLY_PER_MONTH_AGOROT) })}</p>
          <p className="text-sm text-muted-foreground">{t('settings.platform_plan.billed_yearly', { total: f.money(PLAN_PRICE_AGOROT.year) })}</p>
        </div>
      ) : (
        <div className="space-y-1">
          <p className="text-2xl font-semibold">{t('settings.platform_plan.per_month', { price: f.money(PLAN_PRICE_AGOROT.month) })}</p>
          <p className="text-sm text-muted-foreground">{t('settings.platform_plan.billed_monthly')}</p>
        </div>
      )}
      </>)}
      {offer?.setup_agorot != null && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 shrink-0" checked={privateSetup} onChange={(e) => setPrivateSetup(e.target.checked)} />
          <span>{t('settings.platform_plan.private_setup', { price: f.money(offer.setup_agorot) })}</span>
        </label>
      )}
      {firstPlan && privateOffer.isSuccess && !held && <PrivateCodeBox />}
      {SETUP_FOR_SALE && !offer && <HelpChoice value={help} onChange={setHelp} />}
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
        {interval === 'year' && <p className="text-sm text-muted-foreground">{t('settings.platform_plan.no_refund_year')}</p>}
      </div>
    </>
  );
}

function CurrentPlan({ s, returned }: { s: MyStudioSubscription; returned: ReturnType<typeof returnState> }) {
  const { t } = useTranslation();
  const f = useFormat();
  const qc = useQueryClient();
  const tenant = useTenant();
  const interval: PlanInterval = s.billing_interval === 'year' ? 'year' : 'month';
  const nextInterval: PlanInterval = s.pending_interval ?? interval;
  const [error, setError] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: queryKeys.myStudioSubscription(tenant?.id) });
  const onError = (err: Error) => setError(friendlyError(err, t));

  const cancel = useMutation({ mutationFn: setPlanCancelled, onSuccess: refresh, onError });
  const switchPlan = useMutation({ mutationFn: setPlanInterval, onSuccess: refresh, onError });
  const changeCard = useMutation({
    mutationFn: async () => {
      const { body, error: invokeError } = await startCardChange();
      if (body?.ok === true && typeof body.url === 'string') return body.url as string;
      if (body?.code === 'not_set_up') throw new Error(t('settings.platform_plan.not_set_up'));
      throw new Error(functionInvokeErrorMessage(invokeError, body, t('settings.platform_plan.start_failed')));
    },
    onSuccess: (url) => window.location.assign(url),
    onError,
  });

  // Set-up can be added any time after the plan payment (owner: every option at sign-up is also
  // available later), on the saved card.
  const [setupNote, setSetupNote] = useState<'offer_open' | 'unclear' | null>(null);
  const addSetup = useMutation({
    mutationFn: async () => {
      const { body, error: invokeError } = await buySetupLater();
      if (body?.ok === true) return;
      if (body?.code === 'offer_open' || body?.code === 'unclear') {
        setSetupNote(body.code);
        return;
      }
      if (body?.code === 'declined') throw new Error(t('settings.platform_plan.add_setup_declined'));
      if (body?.code === 'not_set_up') throw new Error(t('settings.platform_plan.not_set_up'));
      throw new Error(functionInvokeErrorMessage(invokeError, body, t('settings.platform_plan.start_failed')));
    },
    onSuccess: refresh,
    onError,
  });

  const nextChargeDay = s.next_charge_on ? s.next_charge_on.slice(0, 10) : studioDate();
  const nextPlan = savedPlanCharge({
    billingInterval: s.billing_interval === 'year' ? 'year' : 'month',
    pendingInterval: s.pending_interval ?? null,
    monthlyAmountAgorot: s.monthly_amount_agorot,
    joiningPriceUntil: s.joining_price_until ?? null,
  }, nextChargeDay);
  const next = planPaymentAgorot(nextPlan.interval, { overrideAgorot: nextPlan.overrideAgorot });
  // A launch offer still running: the day it ends, then the normal price.
  const joiningUntil = joiningPriceRuns(s.joining_price_until, studioDate()) ? s.joining_price_until as string : null;
  const cancelled = !!s.cancel_at_period_end;
  const nextDay = s.next_charge_on ? f.day(s.next_charge_on) : null;
  return (
    <>
      <p className="text-sm font-medium">{t(`settings.platform_plan.current_${interval}`)}</p>
      {s.setup_included && <p className="text-sm text-muted-foreground">{t('settings.platform_plan.setup_booked')}</p>}
      {nextDay && (
        <p className="text-sm">
          {cancelled
            ? t('settings.platform_plan.cancelled_until', { date: nextDay })
            : t('settings.platform_plan.next_payment', { amount: f.money(next), date: nextDay })}
        </p>
      )}
      {!cancelled && <p className="text-sm text-muted-foreground">{t(`settings.platform_plan.renews_${nextInterval}`)}</p>}
      {joiningUntil && (
        <p className="text-sm text-muted-foreground">
          {interval === 'year'
            ? t('settings.platform_plan.founding_until', { date: f.day(joiningUntil), price: f.money(PLAN_PRICE_AGOROT.year) })
            : t('settings.platform_plan.joining_until', { date: f.day(joiningUntil), price: f.money(PLAN_PRICE_AGOROT.month) })}
        </p>
      )}
      {!cancelled && nextInterval === 'year' && <p className="text-sm text-muted-foreground">{t('settings.platform_plan.no_refund_year')}</p>}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

      {SETUP_FOR_SALE && !s.setup_included && (
        <div className="space-y-2 border-t border-gray-200 pt-3">
          <p className="text-sm text-muted-foreground">{t('settings.platform_plan.setup_option', { price: f.money(SETUP_FEE_AGOROT) })}</p>
          {setupNote === 'offer_open' && (
            <p className="text-sm" role="status">
              {t('settings.platform_plan.setup_offer_waiting')}{' '}
              <Link className="underline" to="/admin/settings/setup-offer">{t('settings.platform_plan.setup_offer_see')}</Link>
            </p>
          )}
          {setupNote === 'unclear' && <p className="text-sm" role="status">{t('settings.platform_plan.add_setup_unclear')}</p>}
          <Button
            type="button"
            variant="outline"
            disabled={addSetup.isPending || setupNote !== null}
            isLoading={addSetup.isPending}
            onClick={() => {
              setError(null);
              addSetup.mutate();
            }}
          >
            {t('settings.platform_plan.add_setup', { amount: f.money(setupChargeAgorot({ paidForHelpAgorot: s.help_paid_agorot ?? 0 })), last4: s.card_last4 ?? '' })}
          </Button>
        </div>
      )}

      {SETUP_FOR_SALE && !s.setup_included && (
        <HelpPartsLater owned={parseHelpParts(s.help_parts ?? [])} paidForHelpAgorot={s.help_paid_agorot ?? 0} last4={s.card_last4 ?? ''} onPaid={refresh} />
      )}

      {!cancelled && interval === 'month' && nextDay && !joiningUntil && (
        <div className="space-y-2 border-t border-gray-200 pt-3">
          <p className="text-sm">
            {nextInterval === 'year'
              ? t('settings.platform_plan.switching_yearly', { total: f.money(PLAN_PRICE_AGOROT.year), date: nextDay })
              : t('settings.platform_plan.switch_yearly_offer', {
                price: f.money(PLAN_YEARLY_PER_MONTH_AGOROT),
                total: f.money(PLAN_PRICE_AGOROT.year),
                date: nextDay,
              })}
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={switchPlan.isPending}
            isLoading={switchPlan.isPending}
            onClick={() => {
              setError(null);
              switchPlan.mutate(nextInterval === 'year' ? 'month' : 'year');
            }}
          >
            {nextInterval === 'year' ? t('settings.platform_plan.keep_monthly') : t('settings.platform_plan.switch_yearly')}
          </Button>
        </div>
      )}

      <div className="space-y-2 border-t border-gray-200 pt-3">
        <p className="text-sm" role="status">
          {t('settings.platform_plan.card_on_file', { last4: s.card_last4 ?? '', expiry: s.card_expiry ?? '' })}
        </p>
        {returned === 'changed' && <p className="text-sm text-muted-foreground" role="status">{t('settings.platform_plan.card_changing')}</p>}
        <p className="text-sm text-muted-foreground">{t('settings.platform_plan.change_card_hint')}</p>
        <Button
          type="button"
          variant="outline"
          disabled={changeCard.isPending}
          isLoading={changeCard.isPending}
          onClick={() => {
            setError(null);
            changeCard.mutate();
          }}
        >
          {t('settings.platform_plan.change_card')}
        </Button>
      </div>

      <div className="border-t border-gray-200 pt-3">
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
      </div>
    </>
  );
}
