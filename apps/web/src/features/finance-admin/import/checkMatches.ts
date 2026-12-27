import { supabase } from '@/lib/supabase';

/**
 * "Could you check these for us?" (owner, 24 Dec 2026: be super careful about money, but don't
 * annoy the studio). A payment links to a client by itself only when it is certain (same email or
 * full name, nothing clashing: link_imported_income). A likely client (same surname, or named like
 * the job) is only a suggestion. This gathers the suggestions into one line per payer and client,
 * so the studio answers once per person, not once per payment.
 */

export interface SuggestedPayment {
  id: string;
  income_date: string;
  amount_minor: number;
  payer_name: string | null;
  payer_email: string | null;
  payment_method: string | null;
  job_name: string | null;
  description: string | null;
  receipt_book: string | null;
  receipt_number: string | null;
  /** The sheet's other columns, under the studio's own names. */
  extra: Array<{ label: string; value: string }>;
  suggested_person_id: string;
  /** Where the row came from. */
  file_name: string | null;
  sheet_name: string | null;
}

export interface MatchGroup {
  key: string;
  payerName: string;
  personId: string;
  payments: SuggestedPayment[];
}

/**
 * The same key the database groups a payer's rows by (imported_income_name_key): direction marks
 * removed, lower case, other punctuation as spaces, spaces collapsed.
 */
export function payerKey(name: string | null | undefined): string {
  return (name ?? '')
    .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}"'/\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Pure: one line per payer and suggested client, the payer with most payments first. */
export function groupSuggestions(rows: readonly SuggestedPayment[]): MatchGroup[] {
  const groups = new Map<string, MatchGroup>();
  for (const row of rows) {
    // A payer with no name is suggested from the job name: each such row stands alone.
    const name = payerKey(row.payer_name);
    const key = `${row.suggested_person_id}|${name || `row:${row.id}`}`;
    const group = groups.get(key) ?? { key, payerName: row.payer_name?.trim() || row.job_name?.trim() || '', personId: row.suggested_person_id, payments: [] };
    group.payments.push(row);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.payments.length - a.payments.length || a.payerName.localeCompare(b.payerName));
}

type Row = Omit<SuggestedPayment, 'extra' | 'file_name' | 'sheet_name'> & {
  extra: unknown;
  batch: { file_name: string | null; sheet_name: string | null } | Array<{ file_name: string | null; sheet_name: string | null }> | null;
};

export const CheckMatchesService = {
  /** Payments with a likely client the studio hasn't answered yet. */
  async list(tenantId: string): Promise<SuggestedPayment[]> {
    const { data, error } = await supabase
      .from('imported_income')
      .select(
        'id, income_date, amount_minor, payer_name, payer_email, payment_method, job_name, description, receipt_book, receipt_number, extra, suggested_person_id, batch:finance_import_batches(file_name, sheet_name)',
      )
      .eq('tenant_id', tenantId)
      .is('person_id', null)
      .eq('person_set_by_studio', false)
      .not('suggested_person_id', 'is', null)
      .order('income_date', { ascending: false })
      .limit(2000);
    if (error) throw error;
    return ((data ?? []) as unknown as Row[]).map(({ batch, extra, ...row }) => {
      const b = Array.isArray(batch) ? batch[0] : batch;
      return {
        ...row,
        extra: Array.isArray(extra) ? (extra as SuggestedPayment['extra']) : [],
        file_name: b?.file_name ?? null,
        sheet_name: b?.sheet_name ?? null,
      };
    });
  },
};
