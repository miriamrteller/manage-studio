import { supabase } from '@/lib/supabase';
import type { SaveAnswer } from '@/hooks/useSavedField';
import type { TFunction } from 'i18next';

/**
 * What the studio sets for a client's receipts (owner, 29 Dec 2026): their email, saved as it is
 * typed, and "No receipts sent, and no sign-in, for this client". Saving either never sends anything.
 */
export const ClientReceiptSettings = {
  /** The tick, on the client or (not joined to one yet) on every imported payment from that payer. */
  async setNoReceipts(target: { personId: string } | { incomeId: string }, on: boolean): Promise<void> {
    const { error } = await supabase.rpc(
      'set_client_no_receipts',
      'personId' in target ? { p_on: on, p_person_id: target.personId } : { p_on: on, p_income_id: target.incomeId },
    );
    if (error) throw error;
  },

  /** Saves a client's email. "in_use": another client has it, and `name` says who. */
  async saveEmail(
    tenantId: string,
    personId: string,
    email: string,
  ): Promise<{ ok: true } | { ok: false; reason: 'in_use'; name: string | null }> {
    const value = email.trim().toLowerCase() || null;
    const { error } = await supabase
      .from('people')
      .update({ email: value })
      .eq('tenant_id', tenantId)
      .eq('id', personId);
    if (!error) return { ok: true };
    if (error.code !== '23505' || !value) throw error;
    const { data } = await supabase.from('people').select('name').eq('tenant_id', tenantId).eq('email', value).maybeSingle();
    return { ok: false, reason: 'in_use', name: data?.name ?? null };
  },
};

/** The answer of an email save, as the field shows it. */
export function emailSaveAnswer(
  result: { ok: true } | { ok: false; reason: string; name: string | null },
  t: TFunction,
): SaveAnswer {
  if (result.ok) return { ok: true };
  if (result.reason !== 'in_use') return { ok: false, reason: t('finance.client_email.not_an_email') };
  return {
    ok: false,
    reason: result.name
      ? t('finance.client_email.in_use', { name: result.name })
      : t('finance.client_email.in_use_unknown'),
  };
}
