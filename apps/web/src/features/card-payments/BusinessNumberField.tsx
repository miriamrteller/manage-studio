import { useTranslation } from 'react-i18next';
import { isBusinessNumber } from '@shared/cardOnboarding';

/**
 * Sign-up, payments step: the studio's business number (optional; owner, 30 Dec 2026). It ticks card
 * payments and is saved in the studio's legal details, so nobody types it twice.
 */
export function BusinessNumberField({
  value,
  onChange,
  typeAgain,
}: {
  value: string;
  onChange: (value: string) => void;
  /** It was typed before a reload: a sole trader's number is their ID number, so it isn't kept on the device. */
  typeAgain: boolean;
}) {
  const { t } = useTranslation();
  const wrong = value.trim() !== '' && !isBusinessNumber(value);
  return (
    <div className="space-y-2">
      <label className="block font-medium" htmlFor="ss-business-number">{t('card_payments.business_number')}</label>
      <input
        id="ss-business-number"
        className="form-input w-full"
        dir="ltr"
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={wrong}
        aria-describedby="ss-business-number-hint"
      />
      <p id="ss-business-number-hint" className="text-sm text-muted-foreground">{t('card_payments.business_number_hint')}</p>
      {typeAgain && value.trim() === '' && <p className="text-sm" role="status">{t('card_payments.business_number_again')}</p>}
    </div>
  );
}
