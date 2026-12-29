import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { receiptForManualPaymentPossible } from '@shared/paymentReceipt';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { PayDirectService } from '@/features/pay-direct/payDirectService';
import { useOwed } from '../hooks/useOwed';
import { useCashToConfirm } from '../components/CashToConfirm';
import { ImportedReceiptsService } from '../import/importedReceipts';
import {
  PAYMENTS_TODO_RELEASE,
  PaymentsTodoService,
  importedNeedingReceipt,
  owedWithScreenshot,
  paymentsNeedingReceipt,
} from './paymentsTodo';

/** True when this studio has Finance > Payments "To do" (release list: payments_todo). */
export function usePaymentsTodoOn(): boolean {
  return useIsReleased()(PAYMENTS_TODO_RELEASE);
}

/**
 * Everything the two "To do" lists need, read with the same cache keys as the boxes that
 * already show these records, so a change in one place shows in the other at once.
 */
export function usePaymentsTodo(enabled = true) {
  const tenant = useTenant();
  const on = usePaymentsTodoOn() && enabled;
  // Only where the invoicing service makes receipts for payments recorded by hand.
  const receiptsOn = receiptForManualPaymentPossible(tenant?.invoicing_provider);
  const screenshotsOn = useIsReleased()('email_reply_screenshots');

  const payments = useQuery({
    queryKey: queryKeys.paymentsTodoReceipts(tenant?.id),
    queryFn: () => PaymentsTodoService.paymentsWithoutReceipt(tenant!.id),
    enabled: on && receiptsOn && !!tenant?.id,
  });
  const imported = useQuery({
    queryKey: queryKeys.importedIncome(tenant?.id),
    queryFn: () => ImportedReceiptsService.list(tenant!.id),
    enabled: on && receiptsOn && !!tenant?.id,
  });
  const owed = useOwed({ enabled: on });
  const cash = useCashToConfirm(on);
  const toMatch = useQuery({
    queryKey: queryKeys.paymentScreenshotsToMatch(),
    queryFn: () => PayDirectService.listToMatch(),
    enabled: on && screenshotsOn,
  });

  const needsReceipt = useMemo(
    () => (receiptsOn ? paymentsNeedingReceipt(payments.data ?? [], tenant?.invoicing_provider) : []),
    [receiptsOn, payments.data, tenant?.invoicing_provider],
  );
  const importedOpen = useMemo(() => (receiptsOn ? importedNeedingReceipt(imported.data ?? []) : []), [receiptsOn, imported.data]);
  const owedProof = useMemo(() => owedWithScreenshot(owed.items), [owed.items]);
  const cashCount = cash.data?.length ?? 0;
  const toMatchCount = screenshotsOn ? (toMatch.data?.length ?? 0) : 0;

  return {
    on,
    receiptsOn,
    needsReceipt,
    importedOpen,
    owedProof,
    cashNotes: cash.data ?? [],
    toMatch: screenshotsOn ? (toMatch.data ?? []) : [],
    cashCount,
    toMatchCount,
    receiptCount: needsReceipt.length + importedOpen.length,
    recordCount: owedProof.length + cashCount + toMatchCount,
    isLoading: payments.isLoading || imported.isLoading || owed.isLoading,
    error: payments.error ?? imported.error ?? owed.error ?? null,
  };
}
