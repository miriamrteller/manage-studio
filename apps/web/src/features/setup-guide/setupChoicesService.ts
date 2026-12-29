import { supabase } from '@/lib/supabase';
import { parseSetupFirst, type SetupFirstAnswer } from '@shared/setupChecklist';

/** What the studio chose in its setup guide, kept on the studio so every device and OpalSwift's emails agree. */
export interface SetupChoices {
  /** "What would help you most first?": null until it is answered. */
  first: SetupFirstAnswer | null;
  /** Steps skipped: null when none was ever saved on the studio (older skips are in the browser). */
  skipped: string[] | null;
}

export async function fetchSetupChoices(tenantId: string): Promise<SetupChoices> {
  const { data, error } = await supabase.from('tenants').select('setup_first, setup_skipped').eq('id', tenantId).single();
  if (error) throw error;
  return { first: parseSetupFirst(data.setup_first), skipped: data.setup_skipped ?? null };
}

export async function saveSetupFirst(tenantId: string, first: SetupFirstAnswer): Promise<void> {
  const { error } = await supabase.rpc('set_setup_first', { p_tenant_id: tenantId, p_first: first });
  if (error) throw error;
}

export async function saveSetupSkipped(tenantId: string, skipped: string[]): Promise<void> {
  const { error } = await supabase.rpc('set_setup_skipped', { p_tenant_id: tenantId, p_skipped: skipped });
  if (error) throw error;
}
