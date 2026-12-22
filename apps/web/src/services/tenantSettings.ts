import { supabase } from '@/lib/supabase';

/**
 * A studio's own settings: columns of its row in `tenants`. Screens read and save them
 * through here rather than calling the database themselves.
 */

/** One setting as stored (undefined when the studio has none). */
export async function readTenantSetting(tenantId: string, column: string): Promise<unknown> {
  const { data, error } = await supabase.from('tenants').select(column).eq('id', tenantId).single<Record<string, unknown>>();
  if (error) throw error;
  return data?.[column] ?? undefined;
}

/** Saves one or more settings. */
export async function saveTenantSettings(tenantId: string, settings: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.from('tenants').update(settings).eq('id', tenantId);
  if (error) throw error;
}
