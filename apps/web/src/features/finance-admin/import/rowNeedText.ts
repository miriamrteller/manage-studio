import { useTranslation } from 'react-i18next';
import { useInvoicingName } from '@/features/receipts/WhyNoReceipt';
import { emailOwner, type ClientContact, type ImportedIncome, type RowNeed } from './importedReceipts';

/** What is missing on a payment from the studio's sheet, in words, with how to fill it in. */
export function useRowNeedText() {
  const { t } = useTranslation();
  const provider = useInvoicingName();
  return (
    need: RowNeed,
    row: Pick<ImportedIncome, 'payment_method'> & Partial<Pick<ImportedIncome, 'person_id' | 'person'>>,
    email: string,
    clients: ClientContact[],
  ): string => {
    const sheetSays = row.payment_method?.trim();
    if (need === 'method' && sheetSays) return t('finance.receipt_needs.method_unknown', { value: sheetSays });
    const name = need === 'email_in_use' ? emailOwner(row, email, clients)?.name : undefined;
    return t(`finance.receipt_needs.${need}`, { provider, name });
  };
}
