import { useTranslation } from 'react-i18next';
import { cardOnboardingShown } from '@shared/cardOnboarding';
import { isDevSite } from '@/lib/devStudioPicker';

/**
 * "Powered by Takbull" where the studio chooses card payments and receipts (owner, 23 Dec 2026).
 * Text only, no Takbull logo. Takbull's terms forbid using its name without permission, so it
 * shows with the card steps (dev always, live once CARD_ONBOARDING_LIVE), which go live only
 * after Takbull says yes to being named.
 */
export function PoweredByTakbull({ className = '' }: { className?: string }) {
  const { t } = useTranslation();
  if (!cardOnboardingShown(isDevSite())) return null;
  return <p className={`text-xs text-muted-foreground ${className}`}>{t('card_payments.powered_by_takbull')}</p>;
}
