import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { lazyPage as lazy } from '@/lib/lazyPage';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { FEATURES } from '@shared/index';
import { isDevSite } from '@/lib/devStudioPicker';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { fetchMyStudioDeletion, fetchMyStudioSubscription, studioDeletionDay } from '@/services/platformPlan';
import { formatCalendarDay, formatDate, localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE, studioDate } from '@shared/studioTime';
import { bookingsCloseAfterTrial, lastBookingDayAfterPlan, pauseStepStarts, planEndedOn, planEndReason, stoppedPayingAt, trialAccess } from '@shared/platformPlan';
import { PlanPauseContext, type PlanPause } from './planPause';
import { PauseNote } from './PauseNote';
import { showsPlatformPlan } from '@/features/settings/lib/platformPlanShown';

// Every admin page goes through this gate, so what only an ended trial shows loads only then.
const PlatformPlanSection = lazy(() =>
  import('@/features/settings/components/PlatformPlanSection').then((m) => ({ default: m.PlatformPlanSection })),
);

/**
 * Admin pages after a studio stopped paying (owner, 23 Dec 2026, "Ask admins for a plan"; in
 * gentle steps from 31 Dec 2026, PAUSE_STEP_DAYS): for the first week everything works with a
 * kind note; the second week, no new work (useNewWorkPaused); then only "Choose a plan" (or
 * "Update your card" when the card was declined) and "Download your data". Nothing is deleted, and once a plan is
 * paid for everything opens again. The same page shows once a cancelled plan has run out (the terms:
 * "you keep access until the end of the period you paid for"); before 29 Dec 2026 a saved card
 * counted as a plan for ever, so such a studio stayed open for free. Studios with neither a trial
 * end date nor a cancelled plan never see it. While the plan can't be shown, nothing is locked.
 */
/** How long, after coming back from the payment page, the lock page keeps checking. */
export const PAYMENT_CHECK_MS = 5 * 60_000;
/** After this, it says the check is taking longer than usual. */
export const PAYMENT_CHECK_SLOW_MS = 60_000;

/** Back from the payment page (plan_card=done or changed in the address). */
function backFromPayment(): boolean {
  try {
    const v = new URLSearchParams(window.location.search).get('plan_card');
    return v === 'done' || v === 'changed';
  } catch {
    return false;
  }
}

export function TrialEndedGate({ children }: { children: ReactNode }) {
  const tenant = useTenant();
  const devSite = isDevSite();
  const planTest = tenant?.enabled_features?.includes(FEATURES.platform.planTest) ?? false;
  // Bug (26 Dec 2026, private live test): back from paying, the lock still said "Your free trial
  // has ended" while the payment was being confirmed, so it looked as if paying hadn't worked.
  const [returnedAt] = useState(() => (backFromPayment() ? Date.now() : null));
  const [now, setNow] = useState(() => Date.now());
  const checking = returnedAt !== null && now - returnedAt < PAYMENT_CHECK_MS;
  const sub = useQuery({
    queryKey: queryKeys.myStudioSubscription(tenant?.id),
    enabled: !!tenant?.id,
    retry: false,
    queryFn: fetchMyStudioSubscription,
  });
  const { refetch } = sub;
  // Every 5 seconds while checking: ask again, and move the wording on.
  useEffect(() => {
    if (returnedAt === null) return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t - returnedAt < PAYMENT_CHECK_MS) void refetch();
    }, 5000);
    return () => window.clearInterval(id);
  }, [returnedAt, refetch]);
  const s = sub.data;
  if (!s || !showsPlatformPlan(s, devSite, planTest)) return <>{children}</>;
  const planEnd = planEndedOn(s);
  const facts = { trialEndsAt: s.trial_ends_at, hasPlan: !!s.card_last4, planEndedOn: planEnd };
  const access = trialAccess(facts);
  if (access === 'open' || access === 'trial') return <>{children}</>;
  const stopped = stoppedPayingAt(facts);
  const pause: PlanPause = {
    access,
    steps: stopped === null ? null : pauseStepStarts(stopped),
    unpaidPlan: !!planEnd && !!s.card_last4 && planEndReason(s) === 'unpaid',
  };
  // The first two weeks: everything opens as usual, with a kind note (and, from day 7, no new work).
  if (access === 'unpaid' || access === 'limited') {
    return (
      <PlanPauseContext.Provider value={pause}>
        <PauseNote />
        {children}
      </PlanPauseContext.Provider>
    );
  }
  if (returnedAt !== null && s.last_payment_status !== 'failed') {
    return <CheckingPayment state={checking ? (now - returnedAt < PAYMENT_CHECK_SLOW_MS ? 'checking' : 'slow') : 'not_yet'} />;
  }
  return <TrialEndedPage trialEndsAt={s.trial_ends_at} planEnd={planEnd} closed={access === 'bookings_closed'} unpaidPlan={pause.unpaidPlan} />;
}

/** Back from paying, while Takbull's confirmation is on its way: the studio opens by itself. */
function CheckingPayment({ state }: { state: 'checking' | 'slow' | 'not_yet' }) {
  const { t } = useTranslation();
  return (
    <section className="mx-auto max-w-2xl space-y-3 p-6" aria-labelledby="checking-payment-title">
      <h1 id="checking-payment-title" className="text-2xl font-semibold text-foreground">{t('trial_ended.checking_title')}</h1>
      <p role="status">{t(`trial_ended.checking_${state}`)}</p>
    </section>
  );
}

/** Until when clients can still book: the later of the two, as trialAccess decides. */
function bookingsUntil(trialEndsAt: string | null, planEnd: string | null, locale: string): string {
  const afterTrial = trialEndsAt ? bookingsCloseAfterTrial(trialEndsAt) : null;
  const afterPlan = planEnd ? lastBookingDayAfterPlan(planEnd) : null;
  if (afterPlan && (!afterTrial || afterPlan >= studioDate(new Date(afterTrial)))) return formatCalendarDay(afterPlan, locale);
  return formatDate(afterTrial as string, locale, { timeZone: STUDIO_TIME_ZONE });
}

function TrialEndedPage({ trialEndsAt, planEnd, closed, unpaidPlan }: { trialEndsAt: string | null; planEnd: string | null; closed: boolean; unpaidPlan: boolean }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closeDate = bookingsUntil(trialEndsAt, planEnd, localeFor(i18n.language));
  // When the studio is closed and deleted (owner, 31 Dec 2026). Nothing is shown if it can't be read.
  const deletion = useQuery({ queryKey: queryKeys.myStudioDeletion(tenant?.id), enabled: !!tenant?.id, queryFn: fetchMyStudioDeletion, retry: false });
  const deletionDay = studioDeletionDay(deletion.data ?? null);

  return (
    <section className="mx-auto max-w-2xl space-y-6 p-6" aria-labelledby="trial-ended-title">
      <div className="space-y-2">
        <h1 id="trial-ended-title" className="text-2xl font-semibold text-foreground">{t(unpaidPlan ? 'trial_ended.unpaid_title' : planEnd ? 'trial_ended.plan_title' : 'trial_ended.title')}</h1>
        <p>{deletionDay?.closed ? t('trial_ended.closed', { date: formatDate(deletionDay.at, localeFor(i18n.language), { timeZone: STUDIO_TIME_ZONE }) }) : t(unpaidPlan ? 'trial_ended.unpaid_body' : 'trial_ended.body')}</p>
        {deletionDay && !deletionDay.closed && (
          <p>{t('trial_ended.deleted_on', { date: formatDate(deletionDay.at, localeFor(i18n.language), { timeZone: STUDIO_TIME_ZONE }) })}</p>
        )}
        <p className="text-sm text-muted-foreground">
          {closed ? t('trial_ended.bookings_closed') : t('trial_ended.bookings_open', { date: closeDate })}
        </p>
        <p className="text-sm text-muted-foreground">{t('plan_pause.help')}</p>
      </div>
      <Suspense fallback={null}>
        <PlatformPlanSection />
      </Suspense>
      <section className="space-y-2" aria-labelledby="trial-ended-download">
        <h2 id="trial-ended-download" className="text-lg font-semibold text-foreground">{t('trial_ended.download')}</h2>
        <p className="text-sm text-muted-foreground">{t('trial_ended.download_hint')}</p>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <Button
          type="button"
          variant="outline"
          disabled={busy || !tenant?.id}
          isLoading={busy}
          onClick={async () => {
            if (!tenant?.id) return;
            setBusy(true);
            setError(null);
            try {
              const { downloadStudioData } = await import('@/services/studioDataExport');
              await downloadStudioData(tenant.id, tenant.subdomain ?? 'studio', studioDate());
            } catch (err) {
              setError(friendlyError(err, t, 'trial_ended.download_failed'));
            } finally {
              setBusy(false);
            }
          }}
        >
          {t('trial_ended.download')}
        </Button>
      </section>
    </section>
  );
}
