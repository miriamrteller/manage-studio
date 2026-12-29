import { useQuery } from '@tanstack/react-query';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useTenant } from '@/hooks/useTenant';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { supabase } from '@/lib/supabase';
import { queryKeys } from '@/lib/queryKeys';
import { rowState, type ImportedRowFacts } from '@shared/importedReceipts';
import { IMPORTED_RECEIPTS_PATH, OLD_PAYMENTS_PATH, OLD_PAYMENTS_RELEASE } from './paymentsTodo';

/** Pure: how many imported payments the studio has, and how many still wait for a receipt (rowState). */
export function oldPaymentsSummary(rows: readonly ImportedRowFacts[]): { total: number; waiting: number } {
  return { total: rows.length, waiting: rows.filter((r) => rowState(r) === 'needs_receipt').length };
}

/**
 * Whether the studio has imported payments, and how many wait for a receipt: shows or hides
 * Finance › Old payment receipts and puts the number on it. Reads only the four facts rowState
 * needs, under the imported-income key, so every change to those rows refreshes it too.
 */
export function useOldPaymentsSummary(): { released: boolean; total: number; waiting: number; isLoading: boolean } {
  const tenant = useTenant();
  const { user } = useCurrentUser();
  const released = useIsReleased()(OLD_PAYMENTS_RELEASE);
  const enabled = released && !!tenant?.id && (user?.role?.includes('tenant_admin') ?? false);
  const query = useQuery({
    queryKey: [...queryKeys.importedIncome(tenant?.id), 'summary'] as const,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('imported_income')
        .select('payment_id, receipt_number, receipt_book, amount_minor')
        .eq('tenant_id', tenant!.id)
        .limit(2000);
      if (error) throw error;
      return oldPaymentsSummary((data ?? []) as ImportedRowFacts[]);
    },
    enabled,
    staleTime: 60_000,
  });
  return { released, total: query.data?.total ?? 0, waiting: query.data?.waiting ?? 0, isLoading: query.isLoading };
}

/** Where a link to the imported payments' receipts goes: the tab once it is out, else Payments › Receipts. */
export function useImportedReceiptsPath(): string {
  return useIsReleased()(OLD_PAYMENTS_RELEASE) ? OLD_PAYMENTS_PATH : IMPORTED_RECEIPTS_PATH;
}
