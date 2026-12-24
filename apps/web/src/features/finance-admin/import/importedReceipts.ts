import { supabase } from '@/lib/supabase';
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
  payment: { external_document_number: string | null; invoice_url: string | null } | null;
}

export interface ClientContact {
  id: string;
  name: string;
  email: string | null;
  /** Shown with a suggestion so the studio can be sure it's the same person. */
  phone?: string | null;
}

type ClientRow = {
  id: string;
  name: string;
  email: string | null;
  emergency_contact_phone?: string | null;
  contact_preferences?: { whatsapp_number?: string | null } | { whatsapp_number?: string | null }[] | null;
};

/** Pure: a client row with its phone (contact preferences first, as saved for booked clients). */
export function clientContactFromRow(row: ClientRow): ClientContact {
  const prefs = Array.isArray(row.contact_preferences) ? row.contact_preferences[0] : row.contact_preferences;
  const phone = prefs?.whatsapp_number?.trim() || row.emergency_contact_phone?.trim() || null;
  return { id: row.id, name: row.name, email: row.email, phone };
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
 * client is never used: a receipt must not go to a guess (owner, 24 Dec 2026).
 */
export function prefilledEmail(
  row: Pick<ImportedIncome, 'payer_email' | 'person_id'>,
  clients: ClientContact[],
): string {
  if (row.payer_email) return row.payer_email;
  if (!row.person_id) return '';
  return clients.find((c) => c.id === row.person_id)?.email ?? '';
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
        'id, income_date, amount_minor, payer_name, payer_email, payment_method, job_name, receipt_book, receipt_number, payment_id, person_id, person_set_by_studio, suggested_person_id, payment:payments(external_document_number, invoice_url)',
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
      .select('id, name, email, emergency_contact_phone, contact_preferences(whatsapp_number)')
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
