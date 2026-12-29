import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';

export interface CardPaymentsRow {
  card_payments_state: string | null;
  takbull_account_opened_at: string | null;
  payment_provider: string | null;
  invoicing_provider: string | null;
}

export async function fetchCardPaymentsRow(tenantId: string): Promise<CardPaymentsRow> {
  const { data, error } = await supabase
    .from('tenants')
    .select('card_payments_state, takbull_account_opened_at, payment_provider, invoicing_provider')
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

/**
 * Whether OpalSwift opens and pays for this studio's card account now: on a paid plan, or picked by
 * the platform owner. The database's rule, the same one the server checks before it opens anything.
 */
export async function fetchCardAccountOpen(): Promise<boolean> {
  const { data, error } = await supabase.rpc('my_card_account_open');
  if (error) throw error;
  return data === true;
}

/** The studio's own Takbull keys are saved. */
export async function fetchOwnTakbullConnected(): Promise<boolean> {
  const { data, error } = await supabase.rpc('tenant_takbull_connected');
  if (error) throw error;
  return data === true;
}

/** "Yes, something else": the studio makes its receipts in software that doesn't connect. */
export async function saveInvoicingElsewhere(tenantId: string, elsewhere: boolean): Promise<void> {
  const { error } = await supabase.from('tenants').update({ invoicing_elsewhere: elsewhere }).eq('id', tenantId);
  if (error) throw error;
}
