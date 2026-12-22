import { useQuery } from '@tanstack/react-query';
import { FEATURES } from '@shared/index';
import { useTenant } from '@/hooks/useTenant';
import { useFeatureGate } from '@/hooks/useFeatureGate';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { HEALTH_FUND_KEY, fetchHealthFundSettings } from '../service';

/** The feature is out for this studio and it answered "Sports or fitness". */
export function useHealthFundAvailable(): boolean {
  const { hasFeature } = useFeatureGate();
  const released = useIsReleased()('health_fund_apps');
  return released && hasFeature(FEATURES.offerings.healthFundApps);
}

/** The studio's settings, once the feature is available (undefined while loading or when not). */
export function useHealthFundSettings() {
  const tenant = useTenant();
  const available = useHealthFundAvailable();
  return useQuery({
    queryKey: [...HEALTH_FUND_KEY, 'settings', tenant?.id],
    enabled: Boolean(tenant?.id) && available,
    queryFn: () => fetchHealthFundSettings(tenant!.id),
  });
}

/** True once the studio has switched health fund apps on (false while loading, on error, or when not available). */
export function useHealthFundAppsOn(): boolean {
  const available = useHealthFundAvailable();
  const settings = useHealthFundSettings();
  return available && settings.data?.enabled === true;
}
