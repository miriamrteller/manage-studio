/**
 * React hook that exposes the feature gate for the current tenant.
 *
 * Usage:
 *   const { hasFeature, isLoading } = useFeatureGate();
 *   if (hasFeature(FEATURES.billing.recurring)) { ... }
 *
 * The RPC `get_tenant_features(p_tenant_id)` is created by the Batch 3 SQL migration.
 * Until that migration runs, this hook returns hasFeature() === false for all keys.
 * Components must already handle the falsy case gracefully — nothing will break.
 *
 * Caching: TanStack Query staleTime = 5 minutes (matches Deno gate TTL).
 *
 * Signed-in only: the RPC refuses guests (401). The cache key carries the signed-in user, so
 * the empty answer a page got before signing in is never reused after sign-in. Before this,
 * signing in on the studio's own site kept the empty list for 5 minutes and hid Ask OpalSwift
 * (owner, 16 Dec 2026).
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { useTenant } from './useTenant';
import { useAuthSession } from './useAuth';
import type { FeatureKey } from '@shared/index';

import { queryKeys } from '@/lib/queryKeys';
export interface FeatureGateResult {
  hasFeature: (key: FeatureKey) => boolean;
  isLoading: boolean;
}

export function useFeatureGate(): FeatureGateResult {
  const tenant = useTenant();
  const { session, isLoading: sessionLoading } = useAuthSession();
  const userId = session?.user.id ?? null;

  const { data: featureList = [], isLoading } = useQuery<string[]>({
    queryKey: queryKeys.featureGate(tenant?.id, userId),
    queryFn: async () => {
      if (!tenant?.id || !userId) return [];
      const { data, error } = await supabase.rpc('get_tenant_features', {
        p_tenant_id: tenant.id,
      });
      if (error) {
        console.error('[useFeatureGate] RPC error', error.message);
        return [];
      }
      return (data ?? []) as string[];
    },
    enabled: !!tenant?.id && !!userId,
    staleTime: 5 * 60 * 1000,
  });

  const featureSet = useMemo(() => new Set<string>(featureList), [featureList]);

  return {
    hasFeature: (key: FeatureKey) => featureSet.has(key),
    isLoading: sessionLoading || isLoading,
  };
}
