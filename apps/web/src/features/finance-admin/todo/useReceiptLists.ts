import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isRefundDocumentCheck, receiptBox, receiptForManualPaymentPossible, receiptNotSentIsKnown } from '@shared/paymentReceipt';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import {
  ImportedReceiptsService,
  importedRowNoReceipts,
  importedRowNotSent,
  matchesName,
  matchesTyped,
  rowState,
  type ClientContact,
  type ImportedIncome,
} from '../import/importedReceipts';
import { PaymentsTodoService, paymentsNeedingReceipt, type PaymentToReceipt, type ReceiptSource } from './paymentsTodo';

/** One line of the Receipts lists: a payment recorded here, or one from the studio's own sheet. */
export type ReceiptLine =
  | { kind: 'payment'; key: string; date: string; name: string | null; paymentId: string; payment: PaymentToReceipt; incomeId?: string; notSent?: boolean }
  | { kind: 'imported'; key: string; date: string; name: string | null; paymentId: string | null; income: ImportedIncome };

const newestFirst = (a: ReceiptLine, b: ReceiptLine) => b.date.localeCompare(a.date);

const importedLine = (r: ImportedIncome): ReceiptLine => ({
  kind: 'imported', key: `i:${r.id}`, date: r.income_date, name: r.payer_name, paymentId: r.payment_id, income: r,
});
const paymentLine = (p: PaymentToReceipt): ReceiptLine => ({
  kind: 'payment', key: `p:${p.id}`, date: p.paid_at ?? '', name: p.person?.name ?? null, paymentId: p.id, payment: p,
});

/**
 * Pure: every payment that can have a receipt, in the list where the studio looks for it (owner,
 * 29 Dec 2026): needs one; made and not sent yet; the rest that have one; and sheet rows with a
 * receipt from the old system. A payment is only ever in one list, once: a sheet row whose receipt
 * was made also has a payment, and is shown as the sheet row. One whose receipt the invoicing service
 * refused, or may not have made, still needs one, so it is there with why, never under "made". Sheet
 * rows that can't have a receipt at all have a list too, so nobody looks for them in vain.
 */
export function receiptLists(input: {
  imported: ImportedIncome[];
  /** Recorded here, no receipt number yet. */
  withoutReceipt: PaymentToReceipt[];
  /** Recorded here, with a receipt. */
  withReceipt: PaymentToReceipt[];
  clients: ClientContact[];
  invoicingProvider: string | null | undefined;
  source: ReceiptSource;
  search: string;
  /** Made on this visit: one that isn't to be sent stays in view, so it can be opened. */
  madeNow: ReadonlySet<string>;
}): { open: ReceiptLine[]; notSent: ReceiptLine[]; done: ReceiptLine[]; old: ReceiptLine[]; never: ReceiptLine[]; shown: number; total: number } {
  const { imported, invoicingProvider, madeNow } = input;
  const fromSheet = new Set(imported.map((r) => r.payment_id).filter(Boolean));
  const boxOf = (p: PaymentToReceipt) => receiptBox(p, { invoicingProvider, clientEmail: p.person?.email });
  // A refund's unclear credit document is checked on the refund itself, not in these receipt lists.
  const here = (list: PaymentToReceipt[]) => list.filter((p) => !fromSheet.has(p.id) && !isRefundDocumentCheck(boxOf(p)));
  const stateOf = (p: PaymentToReceipt) => boxOf(p).state;

  const sheetRows = input.source === 'here' ? [] : imported;
  const without = input.source === 'imported' ? [] : here(input.withoutReceipt);
  const withOne = input.source === 'imported' ? [] : here(input.withReceipt);

  const asked = sheetRows.filter((r) => rowState(r) === 'sent');
  const notMade = (r: ImportedIncome) => !!r.payment && paymentsNeedingReceipt([r.payment], invoicingProvider).length > 0;
  const receipted = asked.filter((r) => !notMade(r));
  const importedWaits = (r: ImportedIncome) =>
    !!r.payment && receiptNotSentIsKnown(r.payment) && ((!importedRowNoReceipts(r) && !importedRowNotSent(r)) || madeNow.has(`i:${r.id}`));
  const paymentWaits = (p: PaymentToReceipt) =>
    receiptNotSentIsKnown(p) && (!p.person?.no_receipts_or_sign_in || madeNow.has(`p:${p.id}`));
  const making = without.filter((p) => stateOf(p) === 'making');

  const lists = {
    open: [
      ...sheetRows.filter((r) => rowState(r) === 'needs_receipt').map(importedLine),
      ...asked.filter(notMade).map((r) => ({ ...paymentLine(r.payment!), name: r.payer_name ?? r.payment!.person?.name ?? null, incomeId: r.id, notSent: importedRowNotSent(r) })),
      ...paymentsNeedingReceipt(without, invoicingProvider).map(paymentLine),
    ],
    notSent: [...receipted.filter(importedWaits).map(importedLine), ...making.map(paymentLine), ...withOne.filter(paymentWaits).map(paymentLine)],
    done: [
      ...receipted.filter((r) => !importedWaits(r)).map(importedLine),
      ...withOne.filter((p) => !paymentWaits(p)).map(paymentLine),
    ],
    old: sheetRows.filter((r) => rowState(r) === 'old_receipt').map(importedLine),
    never: sheetRows.filter((r) => rowState(r) === 'not_positive').map(importedLine),
  };
  const found = (line: ReceiptLine) =>
    line.kind === 'imported' ? matchesName(line.income, input.clients, input.search) : matchesTyped(line.name ?? '', input.search);
  const all = Object.values(lists).flat();
  const pick = (list: ReceiptLine[]) => list.filter(found).sort(newestFirst);
  const out = { open: pick(lists.open), notSent: pick(lists.notSent), done: pick(lists.done), old: pick(lists.old), never: pick(lists.never) };
  return { ...out, shown: Object.values(out).flat().length, total: all.length };
}

/** Reads what the Receipts lists are made from, with the same cache keys as the other boxes that show these records. */
export function useReceiptRecords(importedOnly: boolean) {
  const tenant = useTenant();
  const enabled = !!tenant?.id;
  const possible = receiptForManualPaymentPossible(tenant?.invoicing_provider);
  const imported = useQuery({
    queryKey: queryKeys.importedIncome(tenant?.id),
    queryFn: () => ImportedReceiptsService.list(tenant!.id),
    enabled,
  });
  const clients = useQuery({
    queryKey: queryKeys.importedIncomeClients(tenant?.id),
    queryFn: () => ImportedReceiptsService.clients(tenant!.id),
    enabled: enabled && (imported.data?.length ?? 0) > 0,
  });
  const without = useQuery({
    queryKey: queryKeys.paymentsTodoReceipts(tenant?.id),
    queryFn: () => PaymentsTodoService.paymentsWithoutReceipt(tenant!.id),
    enabled: enabled && !importedOnly,
  });
  const withOne = useQuery({
    queryKey: queryKeys.paymentsWithReceipt(tenant?.id),
    queryFn: () => PaymentsTodoService.paymentsWithReceipt(tenant!.id),
    enabled: enabled && !importedOnly,
  });
  return {
    tenant,
    /** The studio's invoicing service makes receipts for payments like these. */
    possible,
    imported: useMemo(() => imported.data ?? [], [imported.data]),
    clients: useMemo(() => clients.data ?? [], [clients.data]),
    withoutReceipt: useMemo(() => without.data ?? [], [without.data]),
    withReceipt: useMemo(() => withOne.data ?? [], [withOne.data]),
    isLoading: imported.isLoading || without.isLoading || withOne.isLoading,
    error: imported.error ?? without.error ?? withOne.error ?? null,
  };
}
