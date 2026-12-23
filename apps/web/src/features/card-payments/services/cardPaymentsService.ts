import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';

export interface CardPaymentsRow {
  card_payments_state: string | null;
  takbull_account_opened_at: string | null;
  payment_provider: string | null;
}

export async function fetchCardPaymentsRow(tenantId: string): Promise<CardPaymentsRow> {
  const { data, error } = await supabase
    .from('tenants')
    .select('card_payments_state, takbull_account_opened_at, payment_provider')
    .eq('id', tenantId)
    .single();
  if (error) throw error;
  return data as CardPaymentsRow;
}

export async function saveCardPaymentsState(tenantId: string, state: 'wanted' | 'on' | null): Promise<void> {
  const { error } = await supabase.rpc('set_card_payments_state', { p_tenant_id: tenantId, p_state: state as string });
  if (error) throw error;
}

/** What we hold that helps UPay find the studio's application (never the owner's ID or bank details). */
export interface UpayLookupDetails {
  businessName: string;
  businessNumber: string;
  phone: string;
  businessEmail: string;
}

export async function fetchUpayLookupDetails(): Promise<UpayLookupDetails> {
  const { data, error } = await supabase.functions.invoke('takbull-open-account', { body: { action: 'prefill' } });
  const body = await parseFunctionInvokeBody(data, error);
  if (!body?.prefill) throw new Error('prefill unavailable');
  return body.prefill as UpayLookupDetails;
}
