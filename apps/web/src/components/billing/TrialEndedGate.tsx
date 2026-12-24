import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { FEATURES } from '@shared/index';
import { useHasFeature } from '@/hooks/useHasFeature';
import { isDevSite } from '@/lib/devStudioPicker';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { fetchMyStudioSubscription } from '@/services/platformPlan';
import { downloadStudioData } from '@/services/studioDataExport';
import { formatDate, localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE, studioDate } from '@shared/studioTime';
import { bookingsCloseAfterTrial, trialAccess } from '@shared/platformPlan';
import { PlatformPlanSection, showsPlatformPlan } from '@/features/settings/components/PlatformPlanSection';

/**
 * Admin pages after a free trial ended with no plan (owner, 23 Dec 2026, "Ask admins for a
 * plan"): only "Choose a plan" and "Download your data". Nothing is deleted, and once a plan is
 * paid for everything opens again. Studios without a trial end date never see it. While the
 * plan can't be shown (live site before prices are live), nothing is locked.
 */
export function TrialEndedGate({ children }: { children: ReactNode }) {
  const tenant = useTenant();
  const devSite = isDevSite();
  const { hasFeature } = useHasFeature();
  const planTest = hasFeature(FEATURES.platform.planTest);
  const sub = useQuery({
    queryKey: queryKeys.myStudioSubscription(tenant?.id),
    enabled: !!tenant?.id,
    retry: false,
    queryFn: fetchMyStudioSubscription,
  });
  const s = sub.data;
  if (!s || !showsPlatformPlan(s, devSite, planTest)) return <>{children}</>;
  const access = trialAccess({ trialEndsAt: s.trial_ends_at, hasPlan: !!s.card_last4 });
  if (access === 'open' || access === 'trial') return <>{children}</>;
  return <TrialEndedPage trialEndsAt={s.trial_ends_at as string} closed={access === 'bookings_closed'} />;
}

function TrialEndedPage({ trialEndsAt, closed }: { trialEndsAt: string; closed: boolean }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closeDate = formatDate(bookingsCloseAfterTrial(trialEndsAt), localeFor(i18n.language), { timeZone: STUDIO_TIME_ZONE });

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-6" aria-labelledby="trial-ended-title">
      <div className="space-y-2">
        <h1 id="trial-ended-title" className="text-2xl font-semibold text-foreground">{t('trial_ended.title')}</h1>
        <p>{t('trial_ended.body')}</p>
        <p className="text-sm text-muted-foreground">
          {closed ? t('trial_ended.bookings_closed') : t('trial_ended.bookings_open', { date: closeDate })}
        </p>
      </div>
      <PlatformPlanSection />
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
    </main>
  );
}
