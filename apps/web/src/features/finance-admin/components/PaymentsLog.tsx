import { useState, useMemo } from 'react';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PAY_WAYS_SETTINGS_PATH } from '@/features/settings/lib/settingsPaths';
import { importPath } from '@/lib/importPath';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/shared';
import { ListSearchInput, NoSearchMatches } from '@/components/shared/table';
import { PaymentsLogFiltersBar, usePaymentsLogFilterState } from './PaymentsLogFilters';
import { PaymentsLogTable } from './PaymentsLogTable';
import { PaymentDetailDrawer } from './PaymentDetailDrawer';
import { usePaymentsLog } from '../hooks/usePaymentsLog';
import { PaymentsLogService } from '../services/paymentsLogService';
import type { PaymentLogRow } from '@shared/schemas';
import { exportPaymentsCsv } from '../lib/csvExport';
import { datedCsvFilename } from '../lib/financeAdminUtils';
import { fetchAllPages } from '../lib/pagedFetch';
import { AccountantExportCard } from './AccountantExportCard';
import { ReceiptsForAccountant, useReceiptsForAccountantOn } from '../receipts/ReceiptsForAccountant';
import { ExportPanel } from './ExportPanel';
import { RecordAnyPaymentForm } from '@/features/finance/components/RecordAnyPaymentForm';
import { csvT } from '../lib/csvLanguage';
import type { Language } from '@shared/i18n/languages';
import { CashToConfirm } from './CashToConfirm';
import { PaymentScreenshots } from '@/features/pay-direct/PaymentScreenshots';
import { ScreenshotsToMatch } from '@/features/pay-direct/ScreenshotsToMatch';
import { friendlyError } from '@/lib/userError';
import { receiptSourceFrom, todoTabFrom, type PaymentsTodoTab, type ReceiptSource } from '../todo/paymentsTodo';
import { usePaymentsTodo } from '../todo/usePaymentsTodo';
import { NeedsRecordingList, PaymentsTodoTabs } from '../todo/PaymentsTodo';
import { ReceiptsList } from '../todo/ReceiptsList';

import { queryKeys } from '@/lib/queryKeys';
export function PaymentsLog() {
  const { t, i18n } = useTranslation();
  const receiptsOn = useReceiptsForAccountantOn();
  const { classes } = useWorkModes();
  const tenant = useTenant();
  const {
    filters,
    setFilters,
    payerSearch,
    setPayerSearch,
    page,
    setPage,
  } = usePaymentsLogFilterState();
  const [selectedRow, setSelectedRow] = useState<PaymentLogRow | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const queryClient = useQueryClient();

  const payerIdsQuery = useQuery({
    queryKey: queryKeys.paymentsPayerSearch(tenant?.id, payerSearch),
    queryFn: async () => {
      if (!tenant) throw new Error('Tenant not initialized');
      return PaymentsLogService.searchPayerPersonIds(tenant, payerSearch);
    },
    enabled: !!tenant?.id && payerSearch.trim().length > 0,
  });

  const effectiveFilters = useMemo(() => {
    if (!payerSearch.trim()) return filters;
    const ids = payerIdsQuery.data ?? [];
    if (ids.length === 0) {
      return { ...filters, personIds: ['00000000-0000-0000-0000-000000000000'] };
    }
    return { ...filters, personIds: ids };
  }, [filters, payerSearch, payerIdsQuery.data]);

  const { rows, totalCount, pageSize, isLoading, error } = usePaymentsLog({
    page,
    filters: effectiveFilters,
    enabled: !payerSearch.trim() || payerIdsQuery.isFetched,
  });

  const handleExport = async (csvLanguage: Language) => {
    if (!tenant) return;
    setExportError(null);
    try {
      // Every matching row, page by page: no row cap.
      const exportRows = await fetchAllPages((p, pageSize) =>
        PaymentsLogService.list(tenant, { page: p, pageSize, filters: effectiveFilters }),
      );
      exportPaymentsCsv(exportRows, datedCsvFilename('payments', tenant.subdomain), await csvT(i18n, csvLanguage), classes);
    } catch (err) {
      setExportError(friendlyError(err, t));
    }
  };

  const navigate = useNavigate();
  const importHere = useIsReleased()('easy_to_find');

  // To do (owner, 28 Dec 2026): who needs a receipt, and money still to record. The tab is in
  // the address (?todo=receipts|record) so the Finance page and emails can open it directly.
  const todo = usePaymentsTodo();
  const [searchParams, setSearchParams] = useSearchParams();
  const askedTab = todo.on ? todoTabFrom(searchParams.get('todo')) : 'all';
  const todoTab: PaymentsTodoTab = askedTab === 'receipts' && !todo.receiptsOn ? 'all' : askedTab;
  const setTodoTab = (next: PaymentsTodoTab) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'all') params.delete('todo');
    else params.set('todo', next);
    params.delete('from');
    setSearchParams(params, { replace: true });
  };
  // Receipts: every payment, or only the imported ones (?from=import, where an import ends).
  const setReceiptSource = (next: ReceiptSource) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'all') params.delete('from');
    else params.set('from', next === 'imported' ? 'import' : 'here');
    setSearchParams(params, { replace: true });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">{t('finance.payments.title')}</h1>
          {importHere && (
            <Link to={PAY_WAYS_SETTINGS_PATH} className="text-sm font-medium underline">
              {t('settings.pay_ways.link_from_finance')}
            </Link>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {/* Import here too, where people look for it (easy-to-find audit, 24 Dec 2026). */}
          {importHere && (
            <Button variant="outline" onClick={() => navigate(importPath('money'))}>
              {t('import_button.label')}
            </Button>
          )}
          <Button variant="primary" data-tour="payments-record" aria-expanded={recording} onClick={() => setRecording((v) => !v)}>
            {t('finance.record_payment.open')}
          </Button>
        </div>
      </div>

      {recording && (
        <RecordAnyPaymentForm
          onRecorded={() => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.paymentsLog() });
          }}
        />
      )}

      {todo.on && <PaymentsTodoTabs tab={todoTab} onChange={setTodoTab} todo={todo} />}

      {todoTab === 'receipts' && (
        <ReceiptsList source={receiptSourceFrom(searchParams.get('from'))} onSource={setReceiptSource} />
      )}
      {todoTab === 'record' && <NeedsRecordingList todo={todo} />}

      {todoTab === 'all' && (
        <>
          <CashToConfirm />

          <ScreenshotsToMatch />

          <PaymentScreenshots />

          {/* One Export button, filters folded (audit C10). */}
          <ExportPanel
            files={[
              { key: 'list', label: t('finance.export.file_payments'), onDownload: handleExport },
              {
                key: 'accountant',
                label: t('finance.accountant_export.title'),
                render: (language) => <AccountantExportCard language={language} />,
              },
              ...(receiptsOn
                ? [{ key: 'receipts', label: t('finance.receipts_download.title'), render: () => <ReceiptsForAccountant /> }]
                : []),
            ]}
          />

          {/* Search by name, with whichever filter is on (owner, 29 Dec 2026). */}
          <ListSearchInput
            id="payments-payer-search"
            value={payerSearch}
            onChange={setPayerSearch}
            isSearching={payerIdsQuery.isFetching || isLoading}
            placeholder={t('finance.payments.filter_payer_search')}
          />

          <details className="rounded border border-gray-200 bg-white p-3">
            <summary className="cursor-pointer text-sm font-medium">{t('common.filters.title')}</summary>
            <div className="pt-3">
              <PaymentsLogFiltersBar filters={filters} onChange={setFilters} />
            </div>
          </details>

          {exportError && (
            <div className="alert-error" role="alert">{exportError}</div>
          )}

          {isLoading && (
            <p role="status">{t('finance.payments.loading')}</p>
          )}

          {error && (
            <div className="alert-error" role="alert">{friendlyError(error, t)}</div>
          )}

          {!isLoading && rows.length === 0 && payerSearch.trim() !== '' && (
            <NoSearchMatches query={payerSearch} found={0} onClear={() => setPayerSearch('')} />
          )}
          {!isLoading && rows.length === 0 && payerSearch.trim() === '' && (
            <EmptyState title={t('finance.payments.empty')} message="" />
          )}

          {rows.length > 0 && (
            <>
              <PaymentsLogTable rows={rows} onRowClick={setSelectedRow} />
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm text-gray-600">
                  {t('common.page_n', { page })}
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    {t('common.previous')}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={page * pageSize >= totalCount}
                    onClick={() => setPage(page + 1)}
                  >
                    {t('common.next')}
                  </Button>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {selectedRow && (
        <PaymentDetailDrawer row={selectedRow} onClose={() => setSelectedRow(null)} />
      )}
    </div>
  );
}
