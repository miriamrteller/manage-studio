import { supabase } from '@/lib/supabase';

/** Whether the studio gets OpalSwift's how-to emails (tenants.studio_tips). */
export async function fetchStudioTips(tenantId: string): Promise<boolean> {
  const { data, error } = await supabase.from('tenants').select('studio_tips').eq('id', tenantId).single();
  if (error) throw error;
  return data.studio_tips;
}

/** Saves the studio's choice, and answers what was saved. */
export async function saveStudioTips(tenantId: string, on: boolean): Promise<boolean> {
  const { error } = await supabase.rpc('set_studio_tips', { p_tenant_id: tenantId, p_on: on });
  if (error) throw error;
  return on;
}
