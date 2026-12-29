import { RECEIPT_LANGUAGE_CLIENT_COLUMNS, type ReceiptLanguageClient } from '@shared/receiptLanguage';
import { supabase } from '@/lib/supabase';
import { PERSON_PHONE_SELECT, personPhoneFromRow, type PersonPhoneRow } from '@/lib/personPhone';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import { manualPaymentMethodFromText, type ManualPaymentMethod } from '@shared/paymentMethods';
import { MAX_RECEIPTS_PER_REQUEST } from '@shared/importedReceipts';
import { matchesSearch } from '@shared/nameSearch';
import { NEEDS_RECEIPT_PAYMENT_SELECT } from '@shared/paymentsTodo';
import type { ReceiptProblem } from '@shared/receiptProblems';
import { allPages } from '@/lib/allPages';
import type { PaymentToReceipt } from '../todo/paymentsTodo';

/**
 * Finance -> Import -> "Make receipt": imported income rows that can still get a receipt. Making
 * one sends nothing; "Send receipt" (the receipt box) sends it when the studio chooses.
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
  person?: ({ email: string | null; name?: string | null; no_receipts_or_sign_in?: boolean } & ReceiptLanguageClient) | null;
  /** How it was paid, chosen by the studio; the sheet's own words stay in payment_method. */
  studio_method?: string | null;
  /** The sheet's own note on this payment, shown as it is. */
  description?: string | null;
  /** Every other column of the sheet, by its heading. */
  extra?: unknown;
  /** The studio's choice for this receipt; null: not chosen, and then it isn't sent to the client. */
  send_to_client?: boolean | null;
  /** The comment for its receipt, when the studio changed the one it starts with. */
  receipt_comment?: string | null;
  /** "No receipts sent, and no sign-in", ticked before the payer was joined to a client. */
  no_receipts_or_sign_in?: boolean;
  /** The payment its receipt is made from, once Make receipt was pressed, as the receipt box reads it. */
  payment: PaymentToReceipt | null;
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
  return matchesSearch(typed, [names]);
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

/**
 * Pure: "Don't send to the client". Every payment from the studio's old system starts that way
 * (owner, 29 Dec 2026: "default check all imported payments as not to send to client"); only the
 * studio's own choice changes it.
 */
export function importedRowNotSent(row: { send_to_client?: boolean | null }): boolean {
  return row.send_to_client !== true;
}

/** Pure: how this row was paid: the studio's choice, else what the sheet's words say. */
export function importedRowMethod(row: Pick<ImportedIncome, 'studio_method' | 'payment_method'>): ManualPaymentMethod | null {
  return manualPaymentMethodFromText(row.studio_method) ?? manualPaymentMethodFromText(row.payment_method);
}

/** Pure: whether this row's payer gets no receipts: the client's own tick once joined, else the row's. */
export function importedRowNoReceipts(row: Pick<ImportedIncome, 'person_id' | 'person' | 'no_receipts_or_sign_in'>): boolean {
  return (row.person_id && row.person ? row.person.no_receipts_or_sign_in : row.no_receipts_or_sign_in) === true;
}

/** What a row still needs before its receipt can be made. */
export type RowNeed = 'method' | 'name' | 'email' | 'email_incomplete' | 'email_in_use';

/**
 * Pure: everything that keeps this row's receipt from being made, so the row says it before anything
 * is pressed (owner, 29 Dec 2026: "there needs to be a clear error/warning why"). Empty: it can be
 * made. The same rules as the server (planImportedReceipt): a row with no name in the sheet uses the
 * name of the client it is joined to.
 */
export function importedRowNeeds(
  row: Pick<ImportedIncome, 'payer_name'> & Partial<Pick<ImportedIncome, 'person_id' | 'person'>>,
  email: string,
  method: string | null | undefined,
  needsEmail: boolean,
  clients: ClientContact[] = [],
): RowNeed[] {
  const e = email.trim();
  const needs: RowNeed[] = [];
  if (!method) needs.push('method');
  if (!row.payer_name?.trim() && !(row.person_id && row.person?.name?.trim())) needs.push('name');
  if (!e) {
    if (needsEmail) needs.push('email');
  } else if (!EMAIL_RE.test(e)) needs.push('email_incomplete');
  else if (needsEmail && emailOwner(row, e, clients)) needs.push('email_in_use');
  return needs;
}

/** Pure: the other client this email belongs to, when the row's own client has none saved. */
export function emailOwner(
  row: Partial<Pick<ImportedIncome, 'person_id' | 'person'>>,
  email: string,
  clients: ClientContact[],
): ClientContact | null {
  if (!row.person_id || row.person?.email?.trim()) return null;
  const e = email.trim().toLowerCase();
  return clients.find((c) => c.id !== row.person_id && c.email?.trim().toLowerCase() === e) ?? null;
}

/** Pure: whether this row's receipt can be made with nothing more to fill in. */
export function importedRowReady(...args: Parameters<typeof importedRowNeeds>): boolean {
  return importedRowNeeds(...args).length === 0;
}

export type SendRefusal =
  | 'not_found'
  | 'already_sent'
  | 'has_old_receipt'
  | 'not_positive'
  | 'no_name'
  | 'no_email'
  | 'email_in_use'
  | 'no_method'
  /** Asked for, and the invoicing service said no, didn't answer, or is asked again on its own. */
  | 'refused'
  | 'unsure'
  | 'retrying'
  /** We never heard back about it. */
  | 'no_answer'
  | 'failed';

export type SendResult =
  | { income_id: string; ok: true; payment_id: string }
  | {
      income_id: string;
      ok: false;
      reason: SendRefusal;
      /** email_in_use: whose email it is. */
      name?: string | null;
      /** refused: why, and the invoicing service's own answer. */
      problem?: ReceiptProblem;
      answer?: string | null;
      payment_id?: string;
    };

export const ImportedReceiptsService = {
  async list(tenantId: string): Promise<ImportedIncome[]> {
    return allPages<ImportedIncome>((from, to) =>
      supabase
        .from('imported_income')
        .select(
          'id, income_date, amount_minor, payer_name, payer_email, payment_method, job_name, receipt_book, receipt_number, payment_id, person_id, person_set_by_studio, suggested_person_id, studio_method, no_receipts_or_sign_in, description, extra, receipt_comment, send_to_client, ' +
            `person:people!imported_income_person_id_fkey(email, name, no_receipts_or_sign_in, ${RECEIPT_LANGUAGE_CLIENT_COLUMNS}), payment:payments(${NEEDS_RECEIPT_PAYMENT_SELECT})`,
        )
        .eq('tenant_id', tenantId)
        .order('income_date', { ascending: false })
        .order('id')
        .range(from, to),
    );
  },

  async clients(tenantId: string): Promise<ClientContact[]> {
    const rows = await allPages<ClientRow>((from, to) =>
      supabase
        .from('people')
        .select(`id, name, email, ${PERSON_PHONE_SELECT}`)
        .eq('tenant_id', tenantId)
        .eq('status', 'active')
        .order('name')
        .order('id')
        .range(from, to),
    );
    return rows.map(clientContactFromRow);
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

  /** Saves whether these payments' receipts go to the client. Sends nothing. */
  async saveSend(incomeIds: string[], send: boolean): Promise<void> {
    const { error } = await supabase.rpc('save_imported_income_send', { p_income_ids: incomeIds, p_send: send });
    if (error) throw error;
  },

  /** Saves the comment for this row's receipt; null goes back to the wording it starts with. */
  async saveComment(incomeId: string, comment: string | null): Promise<void> {
    const { error } = await supabase.rpc('save_imported_income_comment', { p_income_id: incomeId, p_comment: comment ?? '' });
    if (error) throw error;
  },

  /**
   * Makes the receipts and sends nothing (owner, 29 Dec 2026: "the create and send must be
   * separate"). In groups of MAX_RECEIPTS_PER_REQUEST; every row asked for comes back with what
   * happened to it, also when a group's answer never came (the groups before it were made).
   */
  async make(rows: Array<{ income_id: string; comment?: string }>): Promise<SendResult[]> {
    const results: SendResult[] = [];
    for (let i = 0; i < rows.length; i += MAX_RECEIPTS_PER_REQUEST) {
      const group = rows.slice(i, i + MAX_RECEIPTS_PER_REQUEST);
      const { data, error } = await supabase.functions.invoke('send-imported-receipts', {
        body: { rows: group, create_only: true },
      });
      const parsed = await parseFunctionInvokeBody(data, error);
      if (parsed?.error === 'receipts_unavailable') throw new Error('receipts_unavailable');
      const answers = error || typeof parsed?.error === 'string' ? [] : (((parsed ?? data) as { results?: SendResult[] })?.results ?? []);
      for (const { income_id } of group) {
        results.push(answers.find((a) => a.income_id === income_id) ?? { income_id, ok: false, reason: 'no_answer' });
      }
    }
    return results;
  },
};
