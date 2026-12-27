import { useTranslation } from 'react-i18next';
import { ExternalLink } from 'lucide-react';
import { payPalMeUrl } from '@shared/paymentMethods';
import { formatCurrency } from '@shared/format';

/**
 * "Pay ₪250 with PayPal" (owner yes, 24 Dec 2026): opens the studio's own PayPal.Me link in a
 * new tab with the amount and currency already at the end, so the client has nothing to type.
 * Nothing goes through OpalSwift: the client then sends a screenshot, as for Bit.
 */
export function PayPalPayButton({
  name,
  amountMinor,
  currency,
}: {
  /** The studio's PayPal.Me name. */
  name: string;
  amountMinor: number;
  currency: string;
}) {
  const { t, i18n } = useTranslation();
  const price = formatCurrency(amountMinor, currency, i18n.language);
  return (
    <div className="space-y-1 pt-1">
      <a
        href={payPalMeUrl(name, amountMinor, currency)}
        target="_blank"
        rel="noopener noreferrer"
        className="flex w-full items-center justify-center gap-2 rounded-md bg-[#ffc439] px-4 py-3 text-base font-semibold text-gray-900 hover:bg-[#f2b630] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
      >
        {t('pay_direct.paypal_pay', { price })}
        <ExternalLink className="h-4 w-4" aria-hidden="true" />
      </a>
      <p className="text-center text-xs text-gray-600">{t('pay_direct.paypal_opens', { price })}</p>
    </div>
  );
}
