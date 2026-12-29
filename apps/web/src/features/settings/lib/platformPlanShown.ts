import { useQuery } from '@tanstack/react-query';
import { fetchMyStudioSubscription, type MyStudioSubscription } from '@/services/platformPlan';
import { isDevSite } from '@/lib/devStudioPicker';
import { useTenant } from '@/hooks/useTenant';
import { FEATURES } from '@shared/index';
import { queryKeys } from '@/lib/queryKeys';
import { platformPlanOpen } from '@shared/platformPlan';

/*
 * Apart from the plan section itself (features/settings/components/PlatformPlanSection.tsx), so the
 * checks that run on every admin page don't bring the whole section with them.
 */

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
