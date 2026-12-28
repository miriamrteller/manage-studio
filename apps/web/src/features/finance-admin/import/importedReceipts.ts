import { supabase } from '@/lib/supabase';
import { PERSON_PHONE_SELECT, personPhoneFromRow, type PersonPhoneRow } from '@/lib/personPhone';
import { functionInvokeErrorMessage, parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import type { ManualPaymentMethod } from '@shared/paymentMethods';
import { MAX_RECEIPTS_PER_REQUEST } from '@shared/importedReceipts';

/**
 * Finance -> Import -> "Send receipt": imported income rows that can still get a receipt.
 */

export interface ImportedIncome {
  id: string;
  income_date: string;
  amount_minor: number;
  payer_name: string | null;
  payer_email: string | null;
  payment_method: string | null;
  job_name: string | null;
  receipt_book: string | null;
  receipt_number: string | null;
  payment_id: string | null;
  /** The client this income came from: linked by the database when exactly one fits, or chosen by the studio. */
  person_id: string | null;
  person_set_by_studio: boolean;
  /** A likely client (same surname, or named like the job) for the studio to confirm. Never used for an email. */
  suggested_person_id: string | null;
  /** The linked client's email, read with the row, so it is never older than the link (27 Dec 2026). */
  person?: { email: string | null } | null;
  payment: { external_document_number: string | null; invoice_url: string | null } | null;
}

export interface ClientContact {
  id: string;
  name: string;
  email: string | null;
  /** Shown with a suggestion so the studio can be sure it's the same person. */
  phone?: string | null;
}

type ClientRow = PersonPhoneRow & {
  id: string;
  name: string;
  email: string | null;
};

/** Pure: a client row with its phone (contact preferences first, as saved for booked clients). */
export function clientContactFromRow(row: ClientRow): ClientContact {
  return { id: row.id, name: row.name, email: row.email, phone: personPhoneFromRow(row) };
}

export type RowState = 'needs_receipt' | 'sent' | 'old_receipt' | 'not_positive';

export function rowState(row: ImportedIncome): RowState {
  if (row.payment_id) return 'sent';
  if (row.receipt_number || row.receipt_book) return 'old_receipt';
  if (!(row.amount_minor > 0)) return 'not_positive';
  return 'needs_receipt';
}

/**
 * Pure: the email to prefill: the row's own, else the linked client's (editable). A suggested
 * client is never used: a receipt must not go to a guess (owner, 24 Dec 2026). The linked
 * client's email comes with the row itself (27 Dec 2026: a separate clients list, kept apart,
 * still held the clients from before an import, so linked rows showed no email).
 */
export function prefilledEmail(
  row: Pick<ImportedIncome, 'payer_email' | 'person_id' | 'person'>,
  clients: ClientContact[],
): string {
  if (row.payer_email) return row.payer_email;
  if (!row.person_id) return '';
  return row.person?.email ?? clients.find((c) => c.id === row.person_id)?.email ?? '';
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Pure: a row can be sent once it has a valid email, a way it was paid and a payer's name. */
export function importedRowReady(row: Pick<ImportedIncome, 'payer_name'>, email: string, method: string | null | undefined): boolean {
  return EMAIL_RE.test(email.trim()) && !!method && !!row.payer_name?.trim();
}

export type SendRefusal =
  | 'not_found'
  | 'already_sent'
  | 'has_old_receipt'
  | 'not_positive'
  | 'no_name'
  | 'no_email'
  | 'no_method'
  | 'failed';

export type SendResult =
  | { income_id: string; ok: true; payment_id: string }
  | { income_id: string; ok: false; reason: SendRefusal };

export const ImportedReceiptsService = {
  async list(tenantId: string): Promise<ImportedIncome[]> {
    const { data, error } = await supabase
      .from('imported_income')
      .select(
        'id, income_date, amount_minor, payer_name, payer_email, payment_method, job_name, receipt_book, receipt_number, payment_id, person_id, person_set_by_studio, suggested_person_id, person:people!imported_income_person_id_fkey(email), payment:payments(external_document_number, invoice_url)',
      )
      .eq('tenant_id', tenantId)
      .order('income_date', { ascending: false })
      .limit(2000);
    if (error) throw error;
    return (data ?? []) as unknown as ImportedIncome[];
  },

  async clients(tenantId: string): Promise<ClientContact[]> {
    const { data, error } = await supabase
      .from('people')
      .select(`id, name, email, ${PERSON_PHONE_SELECT}`)
      .eq('tenant_id', tenantId)
      .eq('status', 'active')
      .order('name')
      .limit(5000);
    if (error) throw error;
    return ((data ?? []) as unknown as ClientRow[]).map(clientContactFromRow);
  },

  /**
   * The studio chooses who an income row came from (null: nobody). The same payer's other rows
   * the studio hasn't chosen get it too. Never changed automatically after. Returns rows set.
   */
  async setClient(incomeId: string, personId: string | null): Promise<number> {
    const { data, error } = await supabase.rpc('set_imported_income_client', {
      p_income_id: incomeId,
      p_person_id: personId as string,
    });
    if (error) throw error;
    return typeof data === 'number' ? data : 1;
  },

  /** Sends in groups of MAX_RECEIPTS_PER_REQUEST; results come back per row. */
  async send(
    rows: Array<{ income_id: string; email?: string; method?: ManualPaymentMethod }>,
    /** The small "make it now, send it later" link: made now, sent when the studio presses "Send receipt" (24 Dec 2026). */
    options: { createOnly?: boolean } = {},
  ): Promise<SendResult[]> {
    const results: SendResult[] = [];
    for (let i = 0; i < rows.length; i += MAX_RECEIPTS_PER_REQUEST) {
      const { data, error } = await supabase.functions.invoke('send-imported-receipts', {
        body: {
          rows: rows.slice(i, i + MAX_RECEIPTS_PER_REQUEST),
          ...(options.createOnly ? { create_only: true } : {}),
        },
      });
      const parsed = await parseFunctionInvokeBody(data, error);
      if (error || (parsed && typeof parsed.error === 'string')) {
        if (parsed?.error === 'receipts_unavailable') throw new Error('receipts_unavailable');
        throw new Error(functionInvokeErrorMessage(error, parsed, 'Could not send the receipts'));
      }
      results.push(...(((parsed ?? data) as { results?: SendResult[] })?.results ?? []));
    }
    return results;
  },
};
