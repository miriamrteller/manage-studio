import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { receiptForManualPaymentPossible } from '@shared/paymentReceipt';
import { RememberedFold } from '@/components/ui/fold';
import { IMPORTED_RECEIPTS_PATH } from '../todo/paymentsTodo';
import { ReceiptsList } from '../todo/ReceiptsList';
import { useReceiptRecords } from '../todo/useReceiptLists';

/**
 * Import page: receipts for imported payments (owner, 29 Dec 2026). They are made in Finance >
 * Payments > Receipts, so here they are one line that leads there. A studio whose receipts are off
 * has no such list in Finance: its line opens here, with whose each payment is and where to switch
 * receipts on.
 */
export function ImportedReceipts() {
  const { t } = useTranslation();
  const { tenant, imported } = useReceiptRecords(true);
  if (imported.length === 0) return null;

  if (receiptForManualPaymentPossible(tenant?.invoicing_provider)) {
    return (
      <section className="flex min-h-12 items-center gap-3 rounded-lg border border-border bg-background px-4 py-2">
        <h2 id="imported-receipts-title" className="min-w-0 flex-1 scroll-mt-20 text-base font-semibold">
          {t('finance.import.receipts.title')}
        </h2>
        <Link to={IMPORTED_RECEIPTS_PATH} className="text-sm font-medium text-primary underline underline-offset-2">
          {t('import_page.in_finance')}
        </Link>
      </section>
    );
  }

  return (
    <RememberedFold id="import.receipts" titleId="imported-receipts-title" title={t('finance.import.receipts.title')}>
      {(tenant?.invoicing_provider ?? 'none') === 'none' && (
        <p className="rounded border border-border bg-muted/40 px-3 py-2 text-sm" role="note">
          {t('finance.import.receipts.off_note')}{' '}
          <Link to="/admin/settings?tab=invoicing" className="font-medium text-primary underline">
            {t('finance.import.receipts.off_link')}
          </Link>
        </p>
      )}
      <ReceiptsList importedOnly />
    </RememberedFold>
  );
}
