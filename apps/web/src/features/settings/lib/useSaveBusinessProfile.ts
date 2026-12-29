import { useMutation } from '@tanstack/react-query';
import type { StudioProfile, WordChoices } from '@shared/index';
import { useTenant } from '@/hooks/useTenant';
import { supabase } from '@/lib/supabase';
import queryClient from '@/lib/query-client';
import { queryKeys } from '@/lib/queryKeys';
import { HEALTH_FUND_KEY } from '@/features/health-fund/service';

/** One change to the studio's business profile. Anything left out stays as it is. */
export interface BusinessProfileChange {
  profile?: StudioProfile;
  healthDeclaration?: boolean;
  sportsFitness?: boolean;
  words?: WordChoices;
}

/**
 * The one way the app saves "How you work" (tenants.teaches_classes and the rest), used by
 * Settings > How you work and by the whole-area switches in Settings > Extra features, so the
 * two places always show and change the same setting. set_business_profile leaves any
 * parameter it isn't sent as it is.
 */
export function useSaveBusinessProfile() {
  const tenant = useTenant();
  return useMutation({
    // One at a time, in the order they were made, so the last choice is the one that stays.
    scope: { id: 'business-profile' },
    mutationFn: async (change: BusinessProfileChange) => {
      const { profile, healthDeclaration, sportsFitness, words } = change;
      const { error } = await supabase.rpc('set_business_profile', {
        p_tenant_id: tenant!.id,
        ...(profile
          ? {
              p_payment_flow: profile.paymentFlow,
              p_teaches_classes: profile.teachesClasses,
              p_family_accounts: profile.familyAccounts,
              p_client_booking: profile.clientBooking,
            }
          : {}),
        ...(healthDeclaration !== undefined ? { p_health_declaration: healthDeclaration } : {}),
        ...(words !== undefined ? { p_words: words } : {}),
        ...(sportsFitness !== undefined ? { p_sports_fitness: sportsFitness } : {}),
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.tenant() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.tenantLegalProfile() }),
        queryClient.invalidateQueries({ queryKey: HEALTH_FUND_KEY }),
        queryClient.invalidateQueries({ queryKey: queryKeys.featureGate() }),
      ]);
    },
  });
}
