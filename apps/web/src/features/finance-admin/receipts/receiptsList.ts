import type { PaymentLogRow } from '@shared/schemas';
import { receiptNotSentIsKnown } from '@shared/paymentReceipt';
import { paymentDocumentStatus } from '../lib/paymentDocuments';
import { receiptsPeriodRange } from './receiptsDownload';

/**
 * Finance > Receipts (owner, 29 Dec 2026, choice B): every receipt made, found by name, dates,
 * sent or not, and receipt or refund. Download takes exactly what the list shows, or only the
 * ticked ones when some are ticked (owner, 29 Dec 2026: "we only want to download a filtered set").
 * Pure rules here; the page is ReceiptsPage.tsx.
 */

export type ReceiptsPeriod =
  | { mode: 'month'; value: string }
  | { mode: 'year'; value: string }
  | { mode: 'dates'; from: string; to: string };

export type SentFilter = 'all' | 'sent' | 'not_sent';
export type KindFilter = 'all' | 'receipt' | 'refund';

export interface ReceiptsFilters {
  search: string;
  sent: SentFilter;
  kind: KindFilter;
}

/** First and last day of the chosen period. */
export function periodRange(period: ReceiptsPeriod): { from: string; to: string } {
  if (period.mode === 'dates') return { from: period.from, to: period.to };
  return receiptsPeriodRange(period.mode, period.value);
}

/** "Sent", "not sent", or not known (made before sends were written down). */
export function sentState(row: PaymentLogRow): 'sent' | 'not_sent' | 'unknown' {
  if (row.document_sent_at) return 'sent';
  return receiptNotSentIsKnown(row) ? 'not_sent' : 'unknown';
}

/** Pure: the receipts in a period's payments (a payment with no receipt made isn't one). */
export function receiptsOnly(
  rows: readonly PaymentLogRow[],
  tenant: { invoicing_provider?: string | null } | null | undefined,
): PaymentLogRow[] {
  return rows.filter((r) => paymentDocumentStatus(r, tenant).issued);
}

/** Lower case, with Hebrew and Latin compared as typed. */
const fold = (v: string) => v.toLocaleLowerCase().replace(/\s+/g, ' ').trim();

/** Pure: what the list shows for these filters. Search finds the client's name or the receipt number. */
export function filterReceipts(rows: readonly PaymentLogRow[], filters: ReceiptsFilters): PaymentLogRow[] {
  const q = fold(filters.search);
  return rows.filter((r) => {
    if (q) {
      const hay = fold(`${r.person?.name ?? ''} ${r.external_document_number ?? ''} ${r.offering?.name ?? ''}`);
      if (!hay.includes(q)) return false;
    }
    if (filters.sent !== 'all' && sentState(r) !== filters.sent) return false;
    if (filters.kind === 'refund' && r.charge_type !== 'refund') return false;
    if (filters.kind === 'receipt' && r.charge_type === 'refund') return false;
    return true;
  });
}

/**
 * Pure: what Download takes. The ticked ones when some are ticked (and still shown), otherwise
 * everything the list shows. Never more than the list shows.
 */
export function toDownload(shown: readonly PaymentLogRow[], ticked: ReadonlySet<string>): PaymentLogRow[] {
  const picked = shown.filter((r) => ticked.has(r.id));
  return picked.length > 0 ? picked : [...shown];
}
