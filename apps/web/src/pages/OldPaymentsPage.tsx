import { useTranslation } from 'react-i18next';
import { ImportedReceiptsList } from '@/features/finance-admin/import/ImportedReceipts';

/**
 * Finance › Old payment receipts (/admin/finance/old-payments; owner, 29 Dec 2026: "a new tab
 * next to import sheets, not stuck at the bottom under all the imports"). The receipts for the
 * payments from the studio's own sheets: the same list as Payments › Receipts › Imported.
 */
export default function OldPaymentsPage() {
  const { t } = useTranslation();
  return (
    <div className="max-w-5xl space-y-4">
      <h1 className="text-3xl font-bold">{t('nav.tab.old_payments')}</h1>
      <ImportedReceiptsList />
    </div>
  );
}
