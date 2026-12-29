import { supabase } from '@/lib/supabase';
import { PERSON_PHONE_SELECT, personPhoneFromRow, type PersonPhoneRow } from '@/lib/personPhone';
import { functionInvokeErrorMessage, parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import { manualPaymentMethodFromText, type ManualPaymentMethod } from '@shared/paymentMethods';
import { MAX_RECEIPTS_PER_REQUEST } from '@shared/importedReceipts';

/**
 * Finance -> Import -> "Make receipt": imported income rows that can still get a receipt. Making
 * one sends nothing; "Send receipt" (the receipt box) sends it when the studio chooses.
 */

/** The receipt a row became, as the receipt box reads it. */
export interface ImportedRowPayment {
  external_document_number: string | null;
  invoice_url: string | null;
  document_sent_at?: string | null;
  document_send_after_issue?: boolean | null;
  paid_at?: string | null;
}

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
  person?: { email: string | null; no_receipts_or_sign_in?: boolean } | null;
  /** How it was paid, chosen by the studio; the sheet's own words stay in payment_method. */
  studio_method?: string | null;
  /** The sheet's own note on this payment, shown as it is. */
  description?: string | null;
  /** Every other column of the sheet, by its heading. */
  extra?: unknown;
  /** The comment for its receipt, when the studio changed the one it starts with. */
  receipt_comment?: string | null;
  /** "No receipts sent, and no sign-in", ticked before the payer was joined to a client. */
  no_receipts_or_sign_in?: boolean;
  payment: ImportedRowPayment | null;
}

export interface ClientContact {
  id: string;
  name: string;
  email: string | null;
  /** Shown with a suggestion so the studio can be sure it's the same person. */
  phone?: string | null;
}

/** Pure: every typed word is somewhere in these names. Nothing typed fits everything. */
export function matchesTyped(names: string, typed: string): boolean {
  const text = names.toLocaleLowerCase();
  return typed.toLocaleLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w));
}

/** Pure: whether a payment is this person's: the name on the sheet, or the client it is joined to. Every typed word must be there. */
export function matchesName(row: ImportedIncome, clients: ClientContact[], typed: string): boolean {
  const joined = row.person_id ? (clients.find((c) => c.id === row.person_id)?.name ?? '') : '';
  return matchesTyped(`${row.payer_name ?? ''} ${joined}`, typed);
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

// The receipt state of a row lives in packages/shared (28 Dec 2026), one rule for every reader.
export { rowState, type RowState } from '@shared/importedReceipts';

/**
 * Pure: the email the row's receipt goes with: the linked client's own, else the row's. A suggested
 * client is never used: a receipt must not go to a guess (owner, 24 Dec 2026). The linked
 * client's email comes with the row itself (27 Dec 2026: a separate clients list, kept apart,
 * still held the clients from before an import, so linked rows showed no email).
 */
export function prefilledEmail(
  row: Pick<ImportedIncome, 'payer_email' | 'person_id' | 'person'>,
  clients: ClientContact[],
): string {
  if (!row.person_id) return row.payer_email ?? '';
  return row.person?.email || clients.find((c) => c.id === row.person_id)?.email || row.payer_email || '';
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Pure: how this row was paid: the studio's choice, else what the sheet's words say. */
export function importedRowMethod(row: Pick<ImportedIncome, 'studio_method' | 'payment_method'>): ManualPaymentMethod | null {
  return manualPaymentMethodFromText(row.studio_method) ?? manualPaymentMethodFromText(row.payment_method);
}

/** Pure: whether this row's payer gets no receipts: the client's own tick once joined, else the row's. */
export function importedRowNoReceipts(row: Pick<ImportedIncome, 'person_id' | 'person' | 'no_receipts_or_sign_in'>): boolean {
  return (row.person_id && row.person ? row.person.no_receipts_or_sign_in : row.no_receipts_or_sign_in) === true;
}

/**
 * Pure: a receipt can be made once the row has a payer's name and a way it was paid, and an email
 * where the studio's invoicing service needs one (receiptNeedsClientEmail).
 */
export function importedRowReady(
  row: Pick<ImportedIncome, 'payer_name'>,
  email: string,
  method: string | null | undefined,
  needsEmail: boolean,
): boolean {
  const e = email.trim();
  return (e ? EMAIL_RE.test(e) : !needsEmail) && !!method && !!row.payer_name?.trim();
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
        'id, income_date, amount_minor, payer_name, payer_email, payment_method, job_name, receipt_book, receipt_number, payment_id, person_id, person_set_by_studio, suggested_person_id, studio_method, no_receipts_or_sign_in, description, extra, receipt_comment, person:people!imported_income_person_id_fkey(email, no_receipts_or_sign_in), payment:payments(external_document_number, invoice_url, document_sent_at, document_send_after_issue, paid_at)',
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

  /**
   * Saves the client's email typed on a row (on the client once joined, and on the payer's other
   * rows). Nothing is sent. "in_use": another client has it, and `name` says who.
   */
  async saveEmail(
    incomeId: string,
    email: string,
  ): Promise<{ ok: true } | { ok: false; reason: 'in_use' | 'not_an_email'; name: string | null }> {
    const { data, error } = await supabase.rpc('save_imported_income_email', { p_income_id: incomeId, p_email: email });
    if (error) throw error;
    const answer = data as { ok?: boolean; reason?: string; name?: string | null } | null;
    if (answer?.ok === true) return { ok: true };
    if (answer?.reason === 'in_use') return { ok: false, reason: 'in_use', name: answer.name ?? null };
    if (answer?.reason === 'not_an_email') return { ok: false, reason: 'not_an_email', name: null };
    throw new Error('save_imported_income_email gave no answer');
  },

  /** Saves how a row was paid. */
  async saveMethod(incomeId: string, method: ManualPaymentMethod): Promise<void> {
    const { error } = await supabase.rpc('save_imported_income_method', { p_income_id: incomeId, p_method: method });
    if (error) throw error;
  },

  /** Saves the comment for this row's receipt; null goes back to the wording it starts with. */
  async saveComment(incomeId: string, comment: string | null): Promise<void> {
    const { error } = await supabase.rpc('save_imported_income_comment', { p_income_id: incomeId, p_comment: comment ?? '' });
    if (error) throw error;
  },

  /**
   * Makes the receipts and sends nothing (owner, 29 Dec 2026: "the create and send must be
   * separate"). In groups of MAX_RECEIPTS_PER_REQUEST; results come back per row.
   */
  async make(rows: Array<{ income_id: string; comment?: string }>): Promise<SendResult[]> {
    const results: SendResult[] = [];
    for (let i = 0; i < rows.length; i += MAX_RECEIPTS_PER_REQUEST) {
      const { data, error } = await supabase.functions.invoke('send-imported-receipts', {
        body: {
          rows: rows.slice(i, i + MAX_RECEIPTS_PER_REQUEST),
          create_only: true,
        },
      });
      const parsed = await parseFunctionInvokeBody(data, error);
      if (error || (parsed && typeof parsed.error === 'string')) {
        if (parsed?.error === 'receipts_unavailable') throw new Error('receipts_unavailable');
        throw new Error(functionInvokeErrorMessage(error, parsed, 'Could not make the receipts'));
      }
      results.push(...(((parsed ?? data) as { results?: SendResult[] })?.results ?? []));
    }
    return results;
  },
};
