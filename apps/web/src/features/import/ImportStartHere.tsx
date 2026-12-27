import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { ImportedReceiptsService, rowState } from '@/features/finance-admin/import/importedReceipts';

/** Where "Send receipts for imported payments" starts on this page (ImportedReceipts). */
export const RECEIPTS_ANCHOR = 'imported-receipts-title';

/**
 * Top of the Import page (owner, 27 Dec 2026: "where is the import page?? ... why isn't this
 * intuitive?"): what the page does and what to do first, in three short steps, and once there are
 * imported payments still without a receipt, a clear way down to sending them. Reads the same
 * list as "Send receipts for imported payments", so the number is always the one shown there.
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

  return (
    <section className="space-y-3 rounded-lg border border-border bg-muted/40 p-4" aria-labelledby="import-start-title">
      <h2 id="import-start-title" className="text-lg font-semibold">
        {t('import_page.start_here.title')}
      </h2>
      <ol className="list-decimal space-y-1 ps-5 text-sm">
        <li>{t('import_page.start_here.step_upload')}</li>
        <li>{t('import_page.start_here.step_link')}</li>
        <li>{t('import_page.start_here.step_receipts')}</li>
      </ol>
      {waiting > 0 && (
        <a
          href={`#${RECEIPTS_ANCHOR}`}
          className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 outline-offset-2"
        >
          {t('import_page.start_here.go_receipts', { count: waiting })}
        </a>
      )}
    </section>
  );
}
