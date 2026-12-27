import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { PAYER_REFERENCE_MAX } from '@shared/paymentMethods';

/**
 * "PayPal reference (optional)" under the method when PayPal is chosen in Record a payment
 * (27 Dec 2026). Never required: a blank one records the payment as it is. When given, it is
 * kept on the payment and goes on the YPay receipt.
 */
export function PayPalReferenceField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="space-y-1 text-sm">
      <label htmlFor={id} className="block">{t('payment_methods.paypal_reference')}</label>
      <input
        id={id}
        dir="ltr"
        autoComplete="off"
        maxLength={PAYER_REFERENCE_MAX}
        className="w-full rounded border border-border px-3 py-2"
        aria-describedby={`${id}-hint`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">{t('payment_methods.paypal_reference_hint')}</p>
    </div>
  );
}
