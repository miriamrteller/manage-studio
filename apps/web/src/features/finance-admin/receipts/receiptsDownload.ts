import type { PaymentLogRow } from '@shared/schemas';
import { receiptFileName } from '@shared/receiptCopies';
import { paymentDocumentStatus } from '../lib/paymentDocuments';

/**
 * Receipts for your accountant (owner, 24 and 26 Dec 2026): one file with every receipt of a
 * month or a year, plus the list of all its payments. Pure rules here; the box is
 * ReceiptsForAccountant.tsx.
 */

export type ReceiptsPeriodMode = 'month' | 'year';

/** "YYYY-MM" or "YYYY" -> first and last day. */
export function receiptsPeriodRange(mode: ReceiptsPeriodMode, value: string): { from: string; to: string } {
  if (mode === 'year') return { from: `${value}-01-01`, to: `${value}-12-31` };
  const [y, m] = value.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${value}-01`, to: `${value}-${String(last).padStart(2, '0')}` };
}

/** The months offered, newest first, starting with last month (prefilled). `today` is YYYY-MM-DD in studio time. */
export function receiptsMonths(today: string, count = 24): string[] {
  let [y, m] = today.split('-').map(Number);
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
    out.push(`${y}-${String(m).padStart(2, '0')}`);
  }
  return out;
}

/** The years offered, newest first: this year and the three before. */
export function receiptsYears(today: string): string[] {
  const y = Number(today.slice(0, 4));
  return [y, y - 1, y - 2, y - 3].map(String);
}

export interface ReceiptsSummary {
  payments: number;
  /** Receipts whose file we hold: they go in the file. */
  inFile: string[];
  /** Paid, but no receipt made yet. */
  noReceiptYet: number;
  /** A receipt was made, but we hold no copy: listed only. */
  listedOnly: number;
}

/** Pure: what the download will hold. Refunds and payments with no document are only in the list. */
export function summariseReceipts(
  rows: readonly PaymentLogRow[],
  tenant: { invoicing_provider?: string | null } | null | undefined,
): ReceiptsSummary {
  const inFile: string[] = [];
  let noReceiptYet = 0;
  let listedOnly = 0;
  for (const row of rows) {
    const doc = paymentDocumentStatus(row, tenant);
    if (doc.issued) {
      if (row.document_pdf_path || row.invoice_url) inFile.push(row.id);
      else listedOnly += 1;
    } else if (doc.reason === 'missing' && row.charge_type !== 'refund') {
      noReceiptYet += 1;
    }
  }
  return { payments: rows.length, inFile, noReceiptYet, listedOnly };
}

/** Pure: a file name for each receipt in the download, never two the same. */
export function receiptFileNames(rows: readonly PaymentLogRow[], word: string): Map<string, string> {
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const row of rows) {
    let name = receiptFileName({
      date: row.paid_at ?? row.created_at,
      number: row.external_document_number ?? null,
      client: row.person?.name ?? null,
      word,
    });
    for (let n = 2; used.has(name.toLowerCase()); n += 1) name = name.replace(/( \(\d+\))?\.pdf$/, ` (${n}).pdf`);
    used.add(name.toLowerCase());
    out.set(row.id, name);
  }
  return out;
}

/**
 * Fetches one receipt file, trying once more if the first try fails. Null when both fail: the
 * caller lists it as missing (an accountant never gets a file with a receipt silently left out).
 */
export async function fetchReceiptFile(
  url: string,
  get: (url: string) => Promise<Response> = (u) => fetch(u),
  tries = 2,
): Promise<Uint8Array | null> {
  for (let i = 0; i < tries; i += 1) {
    const res = await get(url).catch(() => null);
    if (res?.ok) {
      const bytes = await res.arrayBuffer().catch(() => null);
      if (bytes) return new Uint8Array(bytes);
    }
  }
  return null;
}

/** Pure: the receipts meant for the file that didn't get into it, in the list's order. */
export function missingFromFile(rows: readonly PaymentLogRow[], inFile: readonly string[], got: ReadonlySet<string>): PaymentLogRow[] {
  const meant = new Set(inFile);
  return rows.filter((r) => meant.has(r.id) && !got.has(r.id));
}
