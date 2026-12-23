import { supabase } from '@/lib/supabase';

/**
 * The studio's field of business (tenants.skin), changed from Settings → Business. Only live
 * skins are accepted (the tenants_guard_skin_live trigger refuses any other).
 */
export async function saveBusinessField(tenantId: string, skin: string): Promise<void> {
  const { error } = await supabase.from('tenants').update({ skin }).eq('id', tenantId);
  if (error) throw error;
}
