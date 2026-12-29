import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ReceiptsList } from '../todo/ReceiptsList';
import { useReceiptRecords } from '../todo/useReceiptLists';

/**
 * Import page: receipts for imported payments (owner, 29 Dec 2026). The same list as Finance >
 * Payments > Receipts, with only the imported payments. With receipts off it still shows whose
 * each payment is, and where to switch receipts on.
 */
export function ImportedReceipts() {
  const { t } = useTranslation();
  const { tenant, imported } = useReceiptRecords(true);
  if (imported.length === 0) return null;
  const receiptsOff = (tenant?.invoicing_provider ?? 'none') === 'none';
  return (
    <section className="space-y-3" aria-labelledby="imported-receipts-title">
      <h2 id="imported-receipts-title" className="scroll-mt-20 text-xl font-semibold">
        {t('finance.import.receipts.title')}
      </h2>
      {receiptsOff && (
        <p className="rounded border border-border bg-muted/40 px-3 py-2 text-sm" role="note">
          {t('finance.import.receipts.off_note')}{' '}
          <Link to="/admin/settings?tab=invoicing" className="font-medium text-primary underline">
            {t('finance.import.receipts.off_link')}
          </Link>
        </p>
      )}
      <ReceiptsList importedOnly />
    </section>
  );
}
