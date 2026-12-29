import { useTranslation } from 'react-i18next';
import { MANUAL_PAYMENT_METHODS } from '@shared/paymentMethods';

/** How a payment from the studio's sheet was paid: the same choices on every row, for several rows, and on the client's page. */
export function ReceiptMethodOptions() {
  const { t } = useTranslation();
  return (
    <>
      {/* 'other' is one of the studio's own ways, chosen by name in Record a payment. */}
      {MANUAL_PAYMENT_METHODS.filter((m) => m !== 'other').map((m) => (
        <option key={m} value={m}>
          {t(`finance.import.receipts.methods.${m}`)}
        </option>
      ))}
    </>
  );
}
