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
  if (error) throw new Error(error.message.includes('subdomain_unavailable') ? 'subdomain_unavailable' : error.message);
  return String(data);
}
