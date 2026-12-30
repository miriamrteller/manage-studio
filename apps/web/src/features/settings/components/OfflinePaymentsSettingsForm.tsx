import { useWorkModes } from '@/hooks/useWorkModes';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLanguagesLoaded } from '@/i18n/useLanguagesLoaded';
import { ProviderLimits } from '@/components/providers/ProviderLimits';
import { providerLimitKeys } from '@/lib/providerLimits';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { monthlyFeesForFlow } from '@/features/platform/lib/studioSetupForm';
import { useTenant } from '@/hooks/useTenant';
import { useTenantLegalProfile } from '@/legal/useLegalDocument';
import queryClient from '@/lib/query-client';
import {
  canChoosePaymentProvider,
  cardPaymentOffered,
  invoicingPairsWithPayment,
  isProviderSwitchBlockedError,
  isUnfinishedPaymentProvider,
  jobOnlinePaymentSupported,
  studioHasCardAccount,
  SWITCH_FREE_PAYMENT_PROVIDERS,
} from '@shared/providerPairing';
import { useTenantHasPayment, TENANT_HAS_PAYMENT_QUERY } from '../hooks/useTenantHasPayment';
import {
  NO_MONTHLY_FEE_PAYMENT_PROVIDERS,
  PaymentProviderChoice,
  type ChoosablePaymentProvider,
} from './PaymentProviderChoice';
import { friendlyError } from '@/lib/userError';
import { useInvoicingLockedTo } from '../hooks/useInvoicingLockedTo';

import { queryKeys } from '@/lib/queryKeys';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { useStudioCardSwitch } from '@/features/pay-direct/useStudioCardSwitch';
import { studioCardFactsOf } from '@/features/pay-direct/studioCards';
export const OFFLINE_PAYMENTS = 'offline';
/** Every online provider a studio may have stored; `mock` is never offered. */
export const ONLINE_PAYMENT_PROVIDERS = ['takbull', 'ypay', 'grow', 'icount', 'invoice4u', 'tranzila'] as const;

/**
 * Online providers listed for every studio (owner 23 Dec 2026: Takbull is the default, YPay is
 * for a studio's existing account). Grow and Invoice4U are no longer offered, and iCount and
 * Tranzila are not finished.
 */
export const LISTED_ONLINE_PAYMENT_PROVIDERS = ['takbull', 'ypay'] as const;

/**
 * Pure: the online providers to list. Only Takbull and YPay, plus the studio's saved provider
 * when it is another one, so the form always shows what is stored (never a different name).
 */
export function onlinePaymentChoices(savedProvider: string | null | undefined): string[] {
  return ONLINE_PAYMENT_PROVIDERS.filter(
    (slug) => (LISTED_ONLINE_PAYMENT_PROVIDERS as readonly string[]).includes(slug) || slug === savedProvider,
  );
}
const MAX_INSTRUCTIONS = 2000;

/** Pure: what to store for the chosen mode. */
export function resolvePaymentProviderToSave(input: { offline: boolean; onlineProvider: string }): string {
  return input.offline ? OFFLINE_PAYMENTS : input.onlineProvider;
}

/** Pure: the provider the choice starts on. Anything not offered starts on YPay, the default. */
export function initialChoice(savedProvider: string): ChoosablePaymentProvider {
  return (SWITCH_FREE_PAYMENT_PROVIDERS as readonly string[]).includes(savedProvider)
    ? (savedProvider as ChoosablePaymentProvider)
    : 'ypay';
}

export interface OfflineInstructionsDraftParts {
  /** legal_profile.legal_name, else the studio's name. */
  name?: string | null;
  address?: string | null;
  phone?: string | null;
}

type DraftTranslate = (key: string, opts: Record<string, string | undefined>) => string;

/**
 * Pure: a first draft of the payment instructions from what the studio told us
 * (name, address, phone); unknown parts are left out. Only a suggestion: it
 * fills the empty box and is stored only if the admin saves.
 */
export function draftOfflineInstructions(
  parts: OfflineInstructionsDraftParts,
  t: DraftTranslate,
  lng?: string,
): string {
  const name = (parts.name ?? '').trim();
  const address = (parts.address ?? '').trim();
  const phone = (parts.phone ?? '').trim();
  const base = 'settings.offline_payments.draft';
  const sentences: string[] = [];
  if (name && address) sentences.push(t(`${base}.cash_at_or_transfer`, { address, name, lng }));
  else if (address) sentences.push(t(`${base}.cash_at`, { address, lng }));
  else if (name) sentences.push(t(`${base}.cash_or_transfer`, { name, lng }));
  if (phone) sentences.push(t(`${base}.questions`, { phone, lng }));
  return sentences.join(' ');
}

/**
 * Admin → Setup → Settings: "How parents pay". Offline = tenants.payment_provider 'offline'
 * (public checkout shows "Pay at the studio" with the studio's instructions; admins record
 * each payment). Online = a provider slug; its keys live on the provider's own page.
 *
 * While the studio may still choose (before its first payment, or paying at the studio with no
 * documents) it picks a provider (PaymentProviderChoice); monthly fees follow its payment flow. Otherwise the choice is shown locked with "contact OpalSwift support".
 */
export function OfflinePaymentsSettingsForm() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const isReleased = useIsReleased();
  // Projects (Settings › Business), not the business type: the project pay-link note.
  const { projects, classes } = useWorkModes();
  const hasPayment = useTenantHasPayment(tenant?.id);
  const savedProvider = tenant?.payment_provider ?? OFFLINE_PAYMENTS;
  const savedInstructions = tenant?.offline_payment_instructions ?? '';
  const savedOffline = savedProvider === OFFLINE_PAYMENTS;
  const locked =
    !canChoosePaymentProvider(tenant, hasPayment) ||
    !(SWITCH_FREE_PAYMENT_PROVIDERS as readonly string[]).includes(savedProvider);

  const [choice, setChoice] = useState<ChoosablePaymentProvider>(initialChoice(savedProvider));
  // Not asked: monthly fees follow the studio's payment flow (YPay / Invoice4U mean "no monthly").
  const monthlyFees = (NO_MONTHLY_FEE_PAYMENT_PROVIDERS as readonly string[]).includes(savedProvider)
    ? false
    : monthlyFeesForFlow(tenant?.profile?.paymentFlow ?? 'recurring');
  const [instructions, setInstructions] = useState(savedInstructions);
  // Nothing saved yet: start from a draft built from the studio's details (until the admin types).
  const [edited, setEdited] = useState(false);
  const { data: legal } = useTenantLegalProfile();
  const legalProfile = legal?.profile ?? {};
  // The draft is in the studio's own language, which may not be the one on screen.
  const draftLanguageLoaded = useLanguagesLoaded(legal?.languageDefault ? [legal.languageDefault] : []);
  const draft = savedInstructions.trim() || !draftLanguageLoaded
    ? ''
    : draftOfflineInstructions(
        {
          name: legalProfile.legal_name || legal?.name || tenant?.name,
          address: legalProfile.address,
          phone: legalProfile.phone,
        },
        t as unknown as DraftTranslate,
        legal?.languageDefault,
      );
  const showingDraft = !edited && !!draft;
  const shownInstructions = showingDraft ? draft : instructions;
  const [message, setMessage] = useState<string | null>(null);
  const invoicingProvider = tenant?.invoicing_provider ?? 'none';
  const nextPaymentProvider = locked ? savedProvider : choice;
  const offline = nextPaymentProvider === OFFLINE_PAYMENTS;
  // Changing how customers pay must not leave documents that the invoicing service cannot issue.
  const pairingProblem = !invoicingPairsWithPayment(nextPaymentProvider, invoicingProvider);
  const receiptsLockedTo = useInvoicingLockedTo();
  const pairingProblemText = receiptsLockedTo
    ? t('settings.offline_payments.pairing_locked', { provider: t(`settings.provider_names.${receiptsLockedTo}`) })
    : t('settings.offline_payments.pairing_problem');

  // Depend on saved primitives, not the tenant object, so a refetch with the same values
  // does not reset what the admin is typing.
  useEffect(() => {
    setChoice(initialChoice(savedProvider));
  }, [savedProvider]);
  useEffect(() => {
    setInstructions(savedInstructions);
    setEdited(false);
  }, [savedInstructions]);

  // "Card (online)" (owner yes, 24 Dec 2026; release card_switch): for a studio with a card
  // account, the tick shows and changes the studio's one card switch, decided by
  // cardPaymentOffered, so it and Settings › How clients can pay you never disagree.
  const studioCards = useStudioCardSwitch();
  const tickFollowsCardSwitch = isReleased('card_switch') && studioHasCardAccount(savedProvider);
  const cardOn = cardPaymentOffered(studioCardFactsOf(tenant), { kind: 'checkout' });
  const saveCardSwitch = async (on: boolean) => {
    try {
      await studioCards.save(on);
      setMessage(t('settings.offline_payments.saved'));
    } catch (err) {
      setMessage(friendlyError(err, t));
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!tenant?.id) throw new Error('Tenant not loaded');
      if (pairingProblem) throw new Error(pairingProblemText);
      const { error } = await supabase
        .from('tenants')
        .update({
          payment_provider: nextPaymentProvider,
          // The draft is stored only when its box is shown (paying at the studio) and the admin saves.
          offline_payment_instructions: (offline ? shownInstructions : instructions).trim() || null,
        })
        .eq('id', tenant.id);
      if (error) {
        if (isProviderSwitchBlockedError(error)) throw new Error(t('settings.offline_payments.switch_contact_support'));
        throw error;
      }
    },
    onSuccess: async () => {
      setMessage(t('settings.offline_payments.saved'));
      await queryClient.invalidateQueries({ queryKey: queryKeys.tenant() });
      await queryClient.invalidateQueries({ queryKey: [TENANT_HAS_PAYMENT_QUERY] });
    },
    onError: (err: Error) => setMessage(friendlyError(err, t)),
  });

  if (!tenant) return null;

  return (
    <section className="space-y-4 max-w-lg" aria-labelledby="offline-payments-title">
      <h2 id="offline-payments-title" className="text-lg font-semibold text-foreground">
        {t('settings.offline_payments.title')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('settings.offline_payments.description')}</p>

      {locked ? (
        <>
          <div className="flex items-start gap-2 text-sm">
            {tickFollowsCardSwitch ? (
              // The same value as "Card (online)" (cardPaymentOffered): ticked = no card online.
              // It never changes the provider, so its keys and receipts stay as they are.
              <input
                id="offline-payments-enabled"
                type="checkbox"
                className="mt-1"
                checked={!cardOn}
                onChange={(e) => void saveCardSwitch(!e.target.checked)}
                aria-describedby="offline-payments-enabled-hint"
              />
            ) : (
              <input
                id="offline-payments-enabled"
                type="checkbox"
                className="mt-1"
                checked={savedOffline}
                disabled
                aria-describedby="offline-payments-enabled-hint offline-payments-locked"
                readOnly
              />
            )}
            <div>
              <label htmlFor="offline-payments-enabled" className="font-medium">
                {t('settings.offline_payments.enabled_label')}
              </label>
              <p id="offline-payments-enabled-hint" className="text-muted-foreground">
                {t('settings.offline_payments.enabled_hint')}
              </p>
            </div>
          </div>
          {!savedOffline && (
            <div className="space-y-2">
              <label className="block text-sm font-medium" htmlFor="offline-payments-provider">
                {t('settings.payments.provider')}
              </label>
              <select
                id="offline-payments-provider"
                className="form-input w-full"
                value={savedProvider}
                disabled
                aria-describedby={
                  providerLimitKeys('payment', savedProvider).length > 0
                    ? 'offline-payments-limits offline-payments-locked'
                    : 'offline-payments-locked'
                }
              >
                {onlinePaymentChoices(savedProvider).map((slug) => (
                  <option key={slug} value={slug}>
                    {isUnfinishedPaymentProvider(slug)
                      ? t('settings.offline_payments.provider_not_finished', {
                          provider: t(`settings.offline_payments.providers.${slug}`),
                        })
                      : t(`settings.offline_payments.providers.${slug}`)}
                  </option>
                ))}
              </select>
              <ProviderLimits kind="payment" slug={savedProvider} id="offline-payments-limits" />
            </div>
          )}
          <p id="offline-payments-locked" className="text-sm rounded-lg border border-border bg-muted/40 px-3 py-2">
            {t('settings.offline_payments.switch_contact_support')}
          </p>
        </>
      ) : (
        <PaymentProviderChoice
          idPrefix="settings"
          monthlyFees={monthlyFees}
          provider={choice}
          onProviderChange={setChoice}
        />
      )}

      {offline && (
        <div className="space-y-2">
          <label className="block text-sm font-medium" htmlFor="offline-payment-instructions">
            {t('settings.offline_payments.instructions_label')}
          </label>
          <textarea
            id="offline-payment-instructions"
            className="form-input w-full min-h-32"
            rows={5}
            maxLength={MAX_INSTRUCTIONS}
            value={shownInstructions}
            onChange={(e) => {
              setEdited(true);
              setInstructions(e.target.value);
            }}
            placeholder={t('settings.offline_payments.instructions_placeholder')}
            aria-describedby={
              showingDraft
                ? 'offline-payment-instructions-draft offline-payment-instructions-hint'
                : 'offline-payment-instructions-hint'
            }
          />
          {showingDraft && (
            <p id="offline-payment-instructions-draft" className="text-xs text-muted-foreground">
              {t('settings.offline_payments.draft_hint')}
            </p>
          )}
          <p id="offline-payment-instructions-hint" className="text-xs text-muted-foreground">
            {t(classes ? 'settings.offline_payments.instructions_hint' : 'settings.offline_payments.instructions_hint_general')}
          </p>
          <p className="text-sm rounded-lg border border-border bg-muted/40 px-3 py-2" role="note">
            {t('settings.offline_payments.receipts_note')}
          </p>
        </div>
      )}

      {!offline && projects && !jobOnlinePaymentSupported(nextPaymentProvider) && (
        <p className="text-sm text-muted-foreground" role="note">
          {t('settings.offline_payments.job_payments_hint')}
        </p>
      )}

      {pairingProblem && (
        <p className="text-sm text-destructive" role="alert">
          {pairingProblemText}
        </p>
      )}

      {message && (
        <p className="text-sm text-muted-foreground" role="status">
          {message}
        </p>
      )}

      {/* A locked online studio has nothing to edit here; an offline one keeps its instructions. */}
      {(!locked || savedOffline) && (
        <Button
          type="button"
          variant="primary"
          disabled={saveMutation.isPending || pairingProblem}
          isLoading={saveMutation.isPending}
          onClick={() => saveMutation.mutate()}
        >
          {t('common.save')}
        </Button>
      )}
    </section>
  );
}
