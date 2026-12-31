import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryKeys';

/** After a money import, or undoing one: everything that counts or lists its rows is read again. */
export function refreshFinanceImports(queryClient: QueryClient, tenantId: string | undefined): Promise<unknown> {
  return Promise.all(
    [
      queryKeys.financeImportBatches(tenantId),
      queryKeys.expenseCategories(tenantId),
      queryKeys.expenses(tenantId),
      queryKeys.financeSummary(),
      queryKeys.importedIncome(tenantId),
      queryKeys.importWaitingRows(tenantId),
      queryKeys.importSavedRows(tenantId),
      queryKeys.importMatches(),
      queryKeys.setupGuideFacts(),
    ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
}
