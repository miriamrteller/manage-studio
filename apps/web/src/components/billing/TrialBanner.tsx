import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Alert } from '@/components/ui/alert';
import { fetchMyStudioSubscription } from '@/services/platformPlan';
import { useTenant } from '@/hooks/useTenant';
import { FEATURES } from '@shared/index';
import { useHasFeature } from '@/hooks/useHasFeature';
import { isDevSite } from '@/lib/devStudioPicker';
import { queryKeys } from '@/lib/queryKeys';
import { formatDate, localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE, studioDate } from '@shared/studioTime';
import { trialDaysLeft } from '@shared/platformPlan';
import { showsPlatformPlan, type MyStudioSubscription } from '@/features/settings/components/PlatformPlanSection';

/**
 * For a studio admin on a free trial with no plan yet (owner, 23 Dec 2026): how many days are
 * left, with "Choose a plan" (Settings → Payments). Information only, and it can be closed.
 * Closed early on, it stays closed; in the last 3 days it says the end date and comes back
 * each day. Studios without a trial end date (the studios OpalSwift set up) never see it.
 */
const DISMISS_KEY = 'trial-banner-dismissed';
/** From this many days before the end, the banner names the date and returns daily. */
export const TRIAL_FINAL_DAYS = 3;

function readDismissed(): string | null {
  try {
    return window.localStorage.getItem(DISMISS_KEY);
  } catch {
    return null;
  }
}

/** Pure: what the banner says today, or null for nothing. */
export function trialBannerState(
  s: Pick<MyStudioSubscription, 'trial_ends_at' | 'card_last4'> | null | undefined,
  now: Date = new Date(),
): { daysLeft: number; final: boolean; dismissKey: string } | null {
  if (!s?.trial_ends_at || s.card_last4) return null;
  const daysLeft = trialDaysLeft(s.trial_ends_at, now);
  if (daysLeft <= 0) return null;
  const final = daysLeft <= TRIAL_FINAL_DAYS;
  return { daysLeft, final, dismissKey: final ? `final:${studioDate(now)}` : `early:${s.trial_ends_at}` };
}

export function TrialBanner() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const devSite = isDevSite();
  const { hasFeature } = useHasFeature();
  const planTest = hasFeature(FEATURES.platform.planTest);
  const [dismissed, setDismissed] = useState(readDismissed);
  const sub = useQuery({
    queryKey: queryKeys.myStudioSubscription(tenant?.id),
    enabled: !!tenant?.id,
    retry: false,
    queryFn: fetchMyStudioSubscription,
  });
  const s = sub.data;
  if (!showsPlatformPlan(s, devSite, planTest)) return null;
  const state = trialBannerState(s);
  if (!state || dismissed === state.dismissKey) return null;
  const endDate = formatDate(s!.trial_ends_at as string, localeFor(i18n.language), { timeZone: STUDIO_TIME_ZONE });

  return (
    <Alert
      variant="info"
      role="note"
      className="mb-4"
      dismissLabel={t('trial_banner.dismiss')}
      onDismiss={() => {
        try {
          window.localStorage.setItem(DISMISS_KEY, state.dismissKey);
        } catch {
          // Private mode: it just closes for now.
        }
        setDismissed(state.dismissKey);
      }}
    >
      <p className="text-sm">
        {state.final
          ? t('trial_banner.ends_on', { date: endDate })
          : t('trial_banner.days_left', { count: state.daysLeft })}{' '}
        <Link to="/admin/settings/payments" className="font-medium underline">{t('trial_banner.choose')}</Link>
      </p>
    </Alert>
  );
}
