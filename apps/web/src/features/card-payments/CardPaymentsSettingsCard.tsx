import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { CardAccountForm } from '@/features/settings/components/TakbullOpenAccountForm';
import { useStudioCardSwitch } from '@/features/pay-direct/useStudioCardSwitch';
import { useShowsPlatformPlan } from '@/features/settings/components/PlatformPlanSection';
import { PoweredByTakbull } from './PoweredByTakbull';
import { friendlyError } from '@/lib/userError';
import queryClient from '@/lib/query-client';
import { queryKeys } from '@/lib/queryKeys';
import { CardAccountFacts, CardAccountTrialCosts } from './CardAccountFacts';
import { CardPaymentsWaiting } from './CardPaymentsWaiting';
import { useCardPayments, useSetCardPaymentsState } from './useCardPayments';

export const CARD_PAYMENTS_ANCHOR = 'card-payments';
/** "Your OpalSwift plan" is higher up this same page (PlatformPlanSection). */
const PLAN_ANCHOR = '#platform-plan-title';

function Status({ label }: { label: string }) {
  const { t } = useTranslation();
  return (
    <p className="text-sm">
      {t('card_payments.status_label')}: <span className="font-semibold">{label}</span>
    </p>
  );
}

function ChoosePlan() {
  const { t } = useTranslation();
  return (
    <a
      href={PLAN_ANCHOR}
      className="inline-flex min-h-11 items-center rounded-[var(--radius-button)] bg-primary px-4 py-2 font-medium text-primary-foreground focus-visible:outline-2 outline-offset-2"
    >
      {t('card_payments.trial.choose_plan')}
    </a>
  );
}

/**
 * Settings → Payments → "Card payments" (owner, 23 and 29 Dec 2026). One status line and one next
 * step: on a free trial → what it will cost and "Choose a plan"; on a paid plan → what to know, then
 * the details form; waiting for UPay → next steps, contacts and "UPay approved me"; on; stopped
 * because the plan ended. A studio with its own Takbull account turns cards on itself.
 */
export function CardPaymentsSettingsCard() {
  const { t } = useTranslation();
  const info = useCardPayments();
  const showsPlan = useShowsPlatformPlan();
  const setState = useSetCardPaymentsState();
  const [justOpened, setJustOpened] = useState(false);
  const [filling, setFilling] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const ready = info.shown;
  // Arriving from the Home card (#card-payments): bring the card into view once it's drawn.
  useEffect(() => {
    if (ready && window.location.hash === `#${CARD_PAYMENTS_ANCHOR}`) ref.current?.scrollIntoView({ block: 'start' });
  }, [ready]);

  if (!info.shown) return null;
  const error = setState.isError && (
    <p className="text-sm text-destructive" role="alert">{friendlyError(setState.error, t)}</p>
  );

  const body = (() => {
    if (info.ownTakbull) {
      if (info.state === 'on') return <OnNow />;
      return (
        <>
          <p className="text-sm text-muted-foreground">{t('card_payments.own.intro')}</p>
          <p className="text-sm">{t(info.ownTakbullConnected ? 'card_payments.own.turn_on_hint' : 'card_payments.own.connect_first')}</p>
          {info.ownTakbullConnected && (
            <Button type="button" variant="outline" isLoading={setState.isPending} disabled={setState.isPending} onClick={() => setState.mutate('on')}>
              {t('card_payments.own.turn_on')}
            </Button>
          )}
          {error}
        </>
      );
    }
    if (info.accountOpen && !info.canOpenAccount) {
      return (
        <>
          <Status label={t('card_payments.stopped.status')} />
          <p className="text-sm text-muted-foreground">{t('card_payments.stopped.text')}</p>
          {showsPlan && <ChoosePlan />}
        </>
      );
    }
    if (info.state === 'waiting') {
      return (
        <>
          <Status label={t('card_payments.status_waiting')} />
          <CardPaymentsWaiting />
        </>
      );
    }
    if (info.state === 'on') return <OnNow />;
    // Nothing open: a receipts account already open without cards, or cards at another provider.
    if (!info.canAdd) return null;
    if (!info.canOpenAccount) {
      // A studio OpalSwift set up has no plan page to send it to.
      if (!showsPlan) return null;
      return (
        <>
          <Status label={t('card_payments.trial.status')} />
          <p className="text-sm text-muted-foreground">{t('card_payments.trial.why')}</p>
          <CardAccountTrialCosts />
          <div className="rounded-xl bg-muted px-4 py-3 text-sm">
            <p className="font-medium">{t('card_payments.trial.meanwhile_title')}</p>
            <p>{t('card_payments.trial.meanwhile')}</p>
          </div>
          <ChoosePlan />
        </>
      );
    }
    if (filling && info.state === 'wanted') {
      return (
        <>
          <Status label={t('card_payments.status_wanted')} />
          <p className="text-sm text-muted-foreground">{t('card_payments.wanted_hint')}</p>
          <PoweredByTakbull />
          <CardAccountForm onOpened={() => {
              setJustOpened(true);
              void queryClient.invalidateQueries({ queryKey: queryKeys.cardPayments() });
            }} />
          {!justOpened && (
            <Button type="button" variant="ghost" onClick={() => setFilling(false)}>{t('card_payments.back')}</Button>
          )}
        </>
      );
    }
    return (
      <>
        <Status label={t(info.state === 'wanted' ? 'card_payments.status_wanted' : 'card_payments.status_none')} />
        <p className="text-sm text-muted-foreground">{t('card_payments.before.intro')}</p>
        <CardAccountFacts />
        <PoweredByTakbull />
        <div className="flex flex-wrap gap-3">
          <Button
            type="button"
            variant="primary"
            isLoading={setState.isPending}
            disabled={setState.isPending}
            onClick={() => {
              if (info.state === 'wanted') setFilling(true);
              else setState.mutate('wanted', { onSuccess: () => setFilling(true) });
            }}
          >
            {t('card_payments.before.continue')}
          </Button>
          {info.state === 'wanted' && (
            <Button type="button" variant="outline" disabled={setState.isPending} onClick={() => setState.mutate(null)}>
              {t('card_payments.not_now')}
            </Button>
          )}
        </div>
        {error}
      </>
    );
  })();
  if (!body) return null;

  return (
    <section ref={ref} id={CARD_PAYMENTS_ANCHOR} className="space-y-3 max-w-lg scroll-mt-20" aria-labelledby="card-payments-title">
      <h2 id="card-payments-title" className="text-lg font-semibold text-foreground">{t('card_payments.title')}</h2>
      {body}
    </section>
  );
}

function OnNow() {
  const { t } = useTranslation();
  // The studio's one card switch ("Card (online)"): this line always says what clients see.
  const { on } = useStudioCardSwitch();
  return (
    <>
      <Status label={t(on ? 'card_payments.status_on' : 'card_payments.off_status')} />
      <p className="text-sm text-muted-foreground">{t(on ? 'card_payments.on_hint' : 'card_payments.off_text')}</p>
    </>
  );
}
