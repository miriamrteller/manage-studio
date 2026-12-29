import { useMutation, useQuery } from '@tanstack/react-query';
import { cardOnboardingShown, parseCardPaymentsState, type CardPaymentsState } from '@shared/cardOnboarding';
import {
  fetchCardAccountOpen,
  fetchCardPaymentsRow,
  fetchOwnTakbullConnected,
  saveCardPaymentsState,
  saveInvoicingElsewhere,
} from './services/cardPaymentsService';
import queryClient from '@/lib/query-client';
import { useTenant } from '@/hooks/useTenant';
import { isDevSite } from '@/lib/devStudioPicker';
import { queryKeys } from '@/lib/queryKeys';

export interface CardPaymentsInfo {
  /** Card onboarding shows on this site (dev always, live once CARD_ONBOARDING_LIVE). */
  shown: boolean;
  state: CardPaymentsState | null;
  /** OpalSwift opened the studio's receipts account (Takbull CreateAccount). */
  accountOpen: boolean;
  /**
   * The studio said it already has Takbull ("Already using invoicing software?"): its own account
   * makes its receipts, and nothing is opened for it.
   */
  ownTakbull: boolean;
  /** Its own Takbull keys are saved. */
  ownTakbullConnected: boolean;
  /**
   * A card account can be offered: nothing open yet, and the studio takes payments itself. One on
   * YPay or another card provider already has its cards there.
   */
  canAdd: boolean;
  /**
   * OpalSwift opens (and pays for) the account now: a paid plan, or the platform owner's pick
   * (owner, 29 Dec 2026: "not for trials"). The server checks the same rule (takbull-open-account).
   */
  canOpenAccount: boolean;
  isLoading: boolean;
}

export function useCardPayments(): CardPaymentsInfo {
  const tenant = useTenant();
  const shown = cardOnboardingShown(isDevSite());
  const query = useQuery({
    queryKey: queryKeys.cardPayments(tenant?.id),
    enabled: shown && !!tenant?.id,
    queryFn: async () => {
      const row = await fetchCardPaymentsRow(tenant!.id);
      const ownTakbull = !row.takbull_account_opened_at && row.invoicing_provider === 'takbull';
      const [mayOpen, ownConnected] = await Promise.all([
        fetchCardAccountOpen(),
        ownTakbull ? fetchOwnTakbullConnected() : Promise.resolve(false),
      ]);
      return { row, ownTakbull, mayOpen, ownConnected };
    },
  });
  const row = query.data?.row;
  const accountOpen = !!row?.takbull_account_opened_at;
  const ownTakbull = query.data?.ownTakbull ?? false;
  return {
    shown: shown && !!row,
    state: parseCardPaymentsState(row?.card_payments_state),
    accountOpen,
    ownTakbull,
    ownTakbullConnected: query.data?.ownConnected ?? false,
    canAdd: !!row && !accountOpen && !ownTakbull && row.payment_provider === 'offline',
    canOpenAccount: query.data?.mayOpen ?? false,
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

/** After sign-up: remembers "Yes, something else" to "Already using invoicing software?". */
export async function rememberInvoicingElsewhere(tenantId: string): Promise<void> {
  await saveInvoicingElsewhere(tenantId, true);
}
