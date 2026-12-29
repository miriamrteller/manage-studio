import { useQuery } from '@tanstack/react-query';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useTenant } from '@/hooks/useTenant';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { supabase } from '@/lib/supabase';
import { queryKeys } from '@/lib/queryKeys';
import { rowState, type ImportedRowFacts } from '@shared/importedReceipts';
import type { ReceiptPaymentFacts } from '@shared/paymentReceipt';
import { paymentsNeedingReceipt } from '@shared/paymentsTodo';
import { allPages } from '@/lib/allPages';
import { IMPORTED_RECEIPTS_PATH, OLD_PAYMENTS_PATH, OLD_PAYMENTS_RELEASE } from './paymentsTodo';

type SummaryRow = ImportedRowFacts & { payment?: (ReceiptPaymentFacts & { person?: { email: string | null } | null }) | null };

/**
 * Pure: how many imported payments the studio has, and how many still wait for a receipt: none asked
 * for yet (rowState), or asked for and not made by the invoicing service (the receipt box's own rule).
 */
export function oldPaymentsSummary(rows: readonly SummaryRow[], invoicingProvider?: string | null): { total: number; waiting: number } {
  const waits = (r: SummaryRow) =>
    rowState(r) === 'needs_receipt' || (!!r.payment && paymentsNeedingReceipt([r.payment], invoicingProvider).length > 0);
  return { total: rows.length, waiting: rows.filter(waits).length };
}

/**
 * Whether the studio has imported payments, and how many wait for a receipt: shows or hides
 * Finance › Old payment receipts and puts the number on it. Reads only the facts that
 * decide it, under the imported-income key, so every change to those rows refreshes it too.
 */
export function useOldPaymentsSummary(): { released: boolean; total: number; waiting: number; isLoading: boolean } {
  const tenant = useTenant();
  const { user } = useCurrentUser();
  const released = useIsReleased()(OLD_PAYMENTS_RELEASE);
  const enabled = released && !!tenant?.id && (user?.role?.includes('tenant_admin') ?? false);
  const query = useQuery({
    queryKey: [...queryKeys.importedIncome(tenant?.id), 'summary'] as const,
    queryFn: async () => {
      const rows = await allPages<SummaryRow>((from, to) =>
        supabase
          .from('imported_income')
          .select(
            'payment_id, receipt_number, receipt_book, amount_minor, ' +
              'payment:payments(status, charge_type, provider, payment_method, external_document_id, external_document_number, invoice_url, ' +
              'document_queue(status, document_kind, created_at, last_error), person:people!payments_person_id_fkey(email))',
          )
          .eq('tenant_id', tenant!.id)
          .order('id')
          .range(from, to),
      );
      return oldPaymentsSummary(rows, tenant?.invoicing_provider);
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
