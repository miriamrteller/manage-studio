import { useQuery } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { cardAccountOpeningAllowed, cardOnboardingShown, parseCardPaymentsState, type CardPaymentsState } from '@shared/cardOnboarding';
import { FEATURES } from '@shared/index';
import { useFeatureGate } from '@/hooks/useFeatureGate';
import { fetchCardPaymentsRow, saveCardPaymentsState } from './services/cardPaymentsService';
import queryClient from '@/lib/query-client';
import { useTenant } from '@/hooks/useTenant';
import { isDevSite } from '@/lib/devStudioPicker';
import { queryKeys } from '@/lib/queryKeys';

/** Payment set-ups card onboarding can start from: new studios, which pay at the studio or are on Takbull. */
const STARTS_FROM = ['offline', 'takbull'];

export interface CardPaymentsInfo {
  /** Card onboarding shows on this site (dev always, live once CARD_ONBOARDING_LIVE). */
  shown: boolean;
  state: CardPaymentsState | null;
  /** The studio's receipts account is already open (Takbull CreateAccount). */
  accountOpen: boolean;
  /**
   * "Add card payments" is offered: nothing open yet. A studio whose receipts account is already
   * open without cards waits until Takbull confirms cards can be added to it (asked 23 Dec 2026).
   */
  canAdd: boolean;
  /** The card account may be opened now (the server checks the same: takbull-open-account). */
  canOpenAccount: boolean;
  isLoading: boolean;
}

export function useCardPayments(): CardPaymentsInfo {
  const tenant = useTenant();
  const shown = cardOnboardingShown(isDevSite());
  const { hasFeature } = useFeatureGate();
  const query = useQuery({
    queryKey: queryKeys.cardPayments(tenant?.id),
    enabled: shown && !!tenant?.id,
    queryFn: () => fetchCardPaymentsRow(tenant!.id),
  });
  const row = query.data;
  const state = parseCardPaymentsState(row?.card_payments_state);
  const accountOpen = !!row?.takbull_account_opened_at;
  // The same lock as the server (takbull-open-account and set_card_payments_state).
  const canOpenAccount = cardAccountOpeningAllowed(hasFeature(FEATURES.billing.takbullTesting));
  return {
    shown: shown && !!row,
    state,
    accountOpen,
    canAdd: !!row && !accountOpen && canOpenAccount && STARTS_FROM.includes(row.payment_provider ?? ''),
    canOpenAccount,
    isLoading: query.isLoading,
  };
}

/** Moves the studio's card payments on: 'wanted' (asked for), null (not now) or 'on' (UPay approved). */
export function useSetCardPaymentsState() {
  const tenant = useTenant();
  return useMutation({
    mutationFn: (state: 'wanted' | 'on' | null) => saveCardPaymentsState(tenant!.id, state),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.cardPayments() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.tenant() }),
      ]);
    },
  });
}

/** After sign-up: remembers the "I also want to take card payments" tick. Never blocks sign-up. */
export async function rememberCardPaymentsWanted(tenantId: string): Promise<void> {
  await saveCardPaymentsState(tenantId, 'wanted');
}
