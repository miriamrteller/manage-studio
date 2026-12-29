import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { RELEASES } from './releases';
import { isEarlyStudio, isOwnStudio } from './earlyFeatures';
import { isReleasedFor } from './availability';
import { reachesProvider } from '@shared/releases';
import { studioDate } from '@shared/studioTime';

export const EARLY_FEATURES_QUERY = 'early-features';

/**
 * The studio's "Get new features early" state. `switchOn` is the studio's own switch;
 * `early` also counts OpalSwift HQ and the dev website. `provider` is the studio's invoicing
 * provider, for features meant only for some providers.
 */
export function useEarlyFeatures(): { switchOn: boolean; early: boolean; isLoading: boolean; provider: string | null } {
  const tenant = useTenant();
  const { data, isLoading } = useQuery({
    queryKey: [EARLY_FEATURES_QUERY, tenant?.id],
    enabled: Boolean(tenant?.id),
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data: on, error } = await supabase.rpc('tenant_early_features', { p_tenant_id: tenant!.id });
      if (error) return false;
      return on === true;
    },
  });
  const switchOn = data === true;
  return {
    switchOn,
    early: isEarlyStudio({ switchOn, subdomain: tenant?.subdomain }),
    isLoading: Boolean(tenant?.id) && isLoading,
    provider: tenant?.invoicing_provider ?? null,
  };
}

/**
 * The one check for a new feature: true when this studio has it today. Wrap a new feature's
 * menu item, button or page in it. While the studio's setting loads it answers as for a
 * studio on monthly updates, so nothing flashes on and off.
 */
export function useIsReleased(): (id: string) => boolean {
  const { early, provider } = useEarlyFeatures();
  const tenant = useTenant();
  const own = isOwnStudio({ subdomain: tenant?.subdomain });
  return useCallback(
    (id: string) => {
      const release = RELEASES.find((r) => r.id === id);
      // Unknown ids are not held back: a typo must never hide a live feature.
      if (!release) return true;
      return reachesProvider(release, provider) && isReleasedFor(release, studioDate(), early, own);
    },
    [early, own, provider],
  );
}
