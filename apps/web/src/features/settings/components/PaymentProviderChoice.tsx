import { useState } from 'react';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useTranslation } from 'react-i18next';
import { ProviderLimits } from '@/components/providers/ProviderLimits';
import { providerLimitKeys } from '@/lib/providerLimits';
import { HIDDEN_PAYMENT_PROVIDERS } from '@shared/providerPairing';
import {
  CHOICE_GROUP,
  CHOICE_LEGEND,
  CHOICE_NESTED,
  CHOICE_NOTE,
  CHOICE_RADIO,
  CHOICE_ROW,
} from './choiceStyles';

/** The providers a studio chooses between when setting up or before its first payment. */
export type ChoosablePaymentProvider = 'grow' | 'ypay' | 'invoice4u' | 'offline';

/**
 * Providers no longer offered (owner decision 2026-11-10): shown only to a studio that already
 * uses one, so its saved choice stays visible.
 */
export const OTHER_PAYMENT_PROVIDERS = HIDDEN_PAYMENT_PROVIDERS;

export function isOtherPaymentProvider(slug: string): boolean {
  return (OTHER_PAYMENT_PROVIDERS as readonly string[]).includes(slug);
}

/** Providers OpalSwift can't charge monthly fees through today (no saved cards in our integration). */
export const NO_MONTHLY_FEE_PAYMENT_PROVIDERS = ['ypay', 'invoice4u'] as const;

interface PaymentProviderChoiceProps {
  /** Keeps ids unique when the choice appears twice on a page. */
  idPrefix: string;
  /** Whether the studio charges monthly fees. Not asked: derived from the payment flow. */
  monthlyFees: boolean;
  provider: ChoosablePaymentProvider;
  onProviderChange: (provider: ChoosablePaymentProvider) => void;
}

/**
 * How customers pay, in Settings while the studio may still choose (owner decisions 2026-11-06 and
 * 2026-11-10, docs/plans/PAYMENT-OPTIONS-DECISION.md): by card online through the studio's own YPay
 * account, or "No card payments yet: I'll record payments myself". Cards through Takbull have their
 * own card on the same page (features/card-payments). A studio already on Grow or Invoice4U still
 * sees its saved choice. With monthly fees, YPay says OpalSwift can't charge them through it yet.
 */
export function PaymentProviderChoice({
  idPrefix,
  monthlyFees,
  provider,
  onProviderChange,
}: PaymentProviderChoiceProps) {
  const { t } = useTranslation();
  // Wording for studios without classes (owner, 24 Dec 2026: no class words where there are none).
  const { classes } = useWorkModes();
  // A hidden provider is listed only when it is the studio's saved choice (decided once, so
  // picking YPay does not make it vanish before saving).
  const [savedHidden] = useState(isOtherPaymentProvider(provider) ? provider : null);

  const radio = (slug: ChoosablePaymentProvider) => {
    const limitsId = `${idPrefix}-payment-${slug}-limits`;
    const hasLimits = providerLimitKeys('payment', slug).length > 0;
    return (
      <div key={slug}>
        <label className={CHOICE_ROW}>
          <input
            type="radio"
            className={CHOICE_RADIO}
            name={`${idPrefix}-payment`}
            value={slug}
            checked={provider === slug}
            aria-describedby={hasLimits ? limitsId : undefined}
            onChange={() => onProviderChange(slug)}
          />
          <span>{t(`studio_setup.payment_${slug}`)}</span>
        </label>
        <ProviderLimits kind="payment" slug={slug} id={limitsId} className="ms-11 pb-2 pe-3" />
      </div>
    );
  };

  return (
    <fieldset>
      <legend className={CHOICE_LEGEND}>{t('studio_setup.payment_question')}</legend>
      <div className={CHOICE_GROUP}>
        {radio('ypay')}
        {monthlyFees && provider === 'ypay' && (
          <p className="ms-11 pb-2 pe-3 text-xs text-muted-foreground" role="note">
            {t(classes ? 'payment_choice.ypay_monthly_note' : 'payment_choice.ypay_monthly_note_general')}
          </p>
        )}
        {radio('offline')}
        {savedHidden && (
          <div id={`${idPrefix}-other-providers`} className="py-1">
            <div className={CHOICE_NESTED}>{radio(savedHidden)}</div>
          </div>
        )}
      </div>
      <p className={CHOICE_NOTE} role="note">
        {t('payment_choice.disclaimer')}
      </p>
    </fieldset>
  );
}
