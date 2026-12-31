import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDate, localeFor } from '@shared/format';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import { RememberedFold } from '@/components/ui/fold';
import { FinanceImportService, type ImportBatch } from '@/features/finance-admin/import/financeImportService';
import { refreshFinanceImports } from '@/features/finance-admin/import/refreshFinanceImports';
import { ClientImportService, type ClientImportBatch } from '@/features/students/import/clientImportService';
import { UndoClientImport } from '@/features/students/import/UndoClientImport';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { useTenant } from '@/hooks/useTenant';
import { friendlyError } from '@/lib/userError';
import { queryKeys } from '@/lib/queryKeys';

export type PastTab = { created_at: string } & ({ kind: 'money'; batch: ImportBatch } | { kind: 'clients'; batch: ClientImportBatch });

/** Client and money imports together, one entry per file, the newest file and tab first. */
export function byFile(money: ImportBatch[], clients: ClientImportBatch[]): Array<{ file: string; tabs: PastTab[] }> {
  const all: PastTab[] = [
    ...money.map((batch) => ({ kind: 'money' as const, created_at: batch.created_at, batch })),
    ...clients.map((batch) => ({ kind: 'clients' as const, created_at: batch.created_at, batch })),
  ].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const files = new Map<string, PastTab[]>();
  for (const tab of all) files.set(tab.batch.file_name, [...(files.get(tab.batch.file_name) ?? []), tab]);
  return [...files].map(([file, tabs]) => ({ file, tabs }));
}

/**
 * Past imports (owner, 29 Dec 2026: the page "gets very big"): one line for all of them, one per
 * file inside it, and under each file its tabs, each with what came in and Undo.
 */
export function PastImports() {
  const { t, i18n } = useTranslation();
  const tenantId = useTenant()?.id;
  const queryClient = useQueryClient();
  // Undo a client import (owner, 24 Dec 2026).
  const undoClientsOn = useIsReleased()('client_import_undo');
  const money = useQuery({
    queryKey: queryKeys.financeImportBatches(tenantId),
    queryFn: () => FinanceImportService.listBatches(tenantId!),
    enabled: !!tenantId,
  });
  const clients = useQuery({
    queryKey: queryKeys.clientImportBatches(tenantId),
    queryFn: () => ClientImportService.listBatches(tenantId!),
    enabled: !!tenantId,
  });
  const files = useMemo(() => byFile(money.data ?? [], clients.data ?? []), [money.data, clients.data]);

  const undoMoney = useMutation({
    mutationFn: (batchId: string) => FinanceImportService.undo(batchId),
    onSuccess: () => refreshFinanceImports(queryClient, tenantId),
  });

  if (files.length === 0) return null;
  const day = (iso: string) => formatDate(iso, localeFor(i18n.language));
  const filesText = t('import_page.files', { count: files.length });
  const tabsText = (count: number) => t('import_page.tabs', { count });

  return (
    <RememberedFold
      id="import.past"
      title={t('import_page.past_title')}
      aside={`${filesText}, ${tabsText(files.reduce((n, f) => n + f.tabs.length, 0))}`}
    >
      {undoMoney.error && (
        <div className="alert-error" role="alert">
          {friendlyError(undoMoney.error, t)}
        </div>
      )}
      {files.map(({ file, tabs }) => (
        <RememberedFold key={file} id={`import.past.${tabs[tabs.length - 1].batch.id}`} level={3} title={<bdi>{file}</bdi>} aside={tabsText(tabs.length)}>
          <ul className="divide-y divide-border text-sm">
            {tabs.map((tab) => (
              <li key={tab.batch.id} className="py-3 first:pt-0 last:pb-0">
                {tab.kind === 'money' ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">
                        <bdi>{tab.batch.sheet_name ?? file}</bdi>
                      </p>
                      <p className="text-gray-600">
                        {t('finance.import.history_line', {
                          date: day(tab.created_at),
                          income: tab.batch.income_count,
                          expenses: tab.batch.expense_count,
                          receipts: tab.batch.receipts_matched_count,
                        })}
                        {tab.batch.undone_at && ` · ${t('finance.import.history_undone')}`}
                      </p>
                    </div>
                    {!tab.batch.undone_at && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        isLoading={undoMoney.isPending && undoMoney.variables === tab.batch.id}
                        onClick={() => {
                          if (window.confirm(t('finance.import.undo_confirm'))) undoMoney.mutate(tab.batch.id);
                        }}
                      >
                        {t('finance.import.undo')}
                      </Button>
                    )}
                  </div>
                ) : (
                  <>
                    <p className="font-medium">
                      <bdi>{tab.batch.sheet_name ?? file}</bdi>
                    </p>
                    <p className="text-gray-600">
                      {t('clients_import.history_line', {
                        date: day(tab.created_at),
                        clients: tab.batch.clients_count,
                        skipped: tab.batch.skipped_count,
                      })}
                      {tab.batch.students_count > 0 && ` · ${t('clients_import.done_students', { count: tab.batch.students_count })}`}
                      {tab.batch.shoots_count > 0 && ` · ${t('clients_import.done_shoots', { count: tab.batch.shoots_count })}`}
                    </p>
                    {undoClientsOn && <UndoClientImport batchId={tab.batch.id} undoneAt={tab.batch.undone_at} />}
                  </>
                )}
              </li>
            ))}
          </ul>
        </RememberedFold>
      ))}
    </RememberedFold>
  );
}
