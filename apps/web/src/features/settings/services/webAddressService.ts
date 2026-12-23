import { supabase } from '@/lib/supabase';

/** Whether a web address is free (not used now or before by any studio, not reserved). */
export async function isWebAddressFree(subdomain: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('check_subdomain_available', { p_subdomain: subdomain });
  if (error) throw error;
  return data === true;
}

/** Changes the studio's web address; the old one keeps forwarding. Returns the new address. */
export async function changeWebAddress(subdomain: string): Promise<string> {
  const { data, error } = await supabase.rpc('change_my_subdomain', { p_subdomain: subdomain });
  if (error) {
    const known = ['subdomain_unavailable', 'subdomain_change_used'].find((code) => error.message.includes(code));
    throw new Error(known ?? error.message);
  }
  return String(data);
}

/** Whether the studio has already used its one web address change. */
export async function webAddressChangeUsed(tenantId: string): Promise<boolean> {
  const { data, error } = await supabase.from('tenants').select('subdomain_changed_at').eq('id', tenantId).single();
  if (error) throw error;
  return !!data?.subdomain_changed_at;
}
