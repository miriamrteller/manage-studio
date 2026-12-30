import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PaymentReceiptService } from '@/features/receipts/paymentReceiptService';

/**
 * The link a studio sends on WhatsApp with a receipt (owner, 24 Dec 2026). No sign-in: the key
 * in the address opens that one receipt and nothing else.
 */
export default function ReceiptLinkPage() {
  const { token } = useParams<{ token: string }>();
  const { t } = useTranslation();
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    void PaymentReceiptService.open(token)
      .then((url) => {
        if (cancelled) return;
        if (url) window.location.replace(url);
        else setMissing(true);
      })
      .catch(() => !cancelled && setMissing(true));
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="mx-auto max-w-md p-6 text-center">
      <h1 className="sr-only">{t('finance.receipt_box.open')}</h1>
      <p role="status">
        {missing || !token ? t('finance.receipt_box.link_missing') : t('finance.receipt_box.link_opening')}
      </p>
    </div>
  );
}
