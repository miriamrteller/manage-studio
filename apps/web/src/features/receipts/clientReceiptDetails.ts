import { useQuery } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { type ClientReceiptDetails, parseClientReceiptDetails, type ReceiptDetail } from '@shared/clientReceiptDetails';
import type { SaveAnswer } from '@/hooks/useSavedField';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { supabase } from '@/lib/supabase';

/**
 * A client's address, phone and business number for their receipts (owner, 30 Dec 2026). For a child
 * the database answers with, and saves, the parent's. Saving never makes or sends anything.
 */
export const ClientReceiptDetailsService = {
  async load(personId: string): Promise<ClientReceiptDetails> {
    const { data, error } = await supabase.rpc('get_client_receipt_details', { p_person_id: personId });
    if (error) throw error;
    const details = parseClientReceiptDetails(data);
    if (!details) throw new Error('receipt_details_unreadable');
    return details;
  },

  /** Null: saved. Otherwise why it wasn't. */
  async save(personId: string, detail: ReceiptDetail, value: string): Promise<string | null> {
    const { data, error } = await supabase.rpc('save_client_receipt_detail', { p_person_id: personId, p_field: detail, p_value: value });
    if (error) throw error;
    const answer = data as { ok?: boolean; reason?: string } | null;
    return answer?.ok === true ? null : answer?.reason ?? 'failed';
  },
};

export function useClientReceiptDetails(personId: string) {
  const tenant = useTenant();
  return useQuery({
    queryKey: queryKeys.clientReceiptDetails(tenant?.id, personId),
    enabled: !!tenant?.id,
    queryFn: () => ClientReceiptDetailsService.load(personId),
  });
}

/** The answer of a save, as the field shows it. */
export function detailSaveAnswer(refused: string | null, detail: ReceiptDetail, t: TFunction): SaveAnswer {
  return refused === null ? { ok: true } : { ok: false, reason: t(`finance.receipt_details.incomplete.${detail}`) };
}
