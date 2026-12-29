import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { receiptForManualPaymentPossible } from '@shared/paymentReceipt';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { ImportedReceiptsService, importedRowMethod, rowState } from '@/features/finance-admin/import/importedReceipts';
import { OLD_PAYMENTS_RELEASE } from '@/features/finance-admin/todo/paymentsTodo';
import { useImportedReceiptsPath } from '@/features/finance-admin/todo/useOldPayments';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';

/**
 * Top of the Import page (owner, 27 Dec 2026: "where is the import page?? ... why isn't this
 * intuitive?"): what the page does and what to do first, in three short steps, and once there are
 * imported payments still without a receipt, a clear way to making them. Reads the same
 * list as "Receipts for imported payments", so the number is always the one shown there.
 */
export function ImportStartHere() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const rowsQuery = useQuery({
    queryKey: queryKeys.importedIncome(tenant?.id),
    queryFn: () => ImportedReceiptsService.list(tenant!.id),
    enabled: !!tenant?.id,
  });
  const waiting = (rowsQuery.data ?? []).filter((r) => rowState(r) === 'needs_receipt').length;
  // Said where the sheet came in: without it no receipt can be made (owner, 29 Dec 2026).
  const noMethod = (rowsQuery.data ?? []).filter((r) => rowState(r) === 'needs_receipt' && !importedRowMethod(r)).length;
  const receiptsPath = useImportedReceiptsPath();
  // Its own tab shows the list to every studio, with where to switch receipts on when they are off.
  const ownTab = useIsReleased()(OLD_PAYMENTS_RELEASE);
  const hasRows = (rowsQuery.data ?? []).length > 0;

  return (
    <section className="space-y-3" aria-labelledby="import-start-title">
      <h3 id="import-start-title" className="font-semibold">
        {t('import_page.start_here.title')}
      </h3>
      <ol className="list-decimal space-y-1 ps-5 text-sm">
        <li>{t('import_page.start_here.step_upload')}</li>
        <li>{t('import_page.start_here.step_link')}</li>
        <li>{t('import_page.start_here.step_receipts')}</li>
      </ol>
      {waiting > 0 && (ownTab || receiptForManualPaymentPossible(tenant?.invoicing_provider)) && (
        <Link
          to={receiptsPath}
          className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 outline-offset-2"
        >
          {t('import_page.start_here.go_receipts', { count: waiting })}
        </Link>
      )}
      {noMethod > 0 && receiptForManualPaymentPossible(tenant?.invoicing_provider) && (
        <p className="text-sm text-amber-900" data-testid="import-no-method">
          {t('import_page.start_here.no_method', { count: noMethod })}
        </p>
      )}
      {waiting === 0 && ownTab && hasRows && (
        <Link to={receiptsPath} className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-2">
          {t('import_page.start_here.see_old_payments')}
        </Link>
      )}
    </section>
  );
}
