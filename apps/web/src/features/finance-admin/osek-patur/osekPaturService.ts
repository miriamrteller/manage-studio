import { z } from 'zod';
import { supabase } from '@/lib/supabase';

const YearSchema = z.object({
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.string().nullable(),
  currency: z.string(),
  months: z.array(z.number().int()).max(12),
  elsewhere_minor: z.number().int().nonnegative(),
  hidden_step: z.string().nullable(),
});
export type OsekPaturYearRow = z.infer<typeof YearSchema>;

/** The largest amount the database takes (osek_patur_years.elsewhere_minor). */
export const ELSEWHERE_MAX_MINOR = 10_000_000_000;

export async function fetchOsekPaturYear(tenantId: string): Promise<OsekPaturYearRow> {
  const { data, error } = await supabase.rpc('get_osek_patur_year', { p_tenant_id: tenantId });
  if (error) throw error;
  return YearSchema.parse(data);
}

/** Saves one of the two, and leaves the other as it is. */
export async function saveOsekPaturYear(
  tenantId: string,
  year: number,
  change: { elsewhere_minor: number } | { hidden_step: string },
): Promise<void> {
  const { error } = await supabase
    .from('osek_patur_years')
    .upsert({ tenant_id: tenantId, year, ...change }, { onConflict: 'tenant_id,year' });
  if (error) throw error;
}

/** Whether the studio gets the email at 70% (tenants.osek_patur_emails). */
export async function fetchOsekPaturEmails(tenantId: string): Promise<boolean> {
  const { data, error } = await supabase.from('tenants').select('osek_patur_emails').eq('id', tenantId).single();
  if (error) throw error;
  return data.osek_patur_emails;
}

export async function saveOsekPaturEmails(tenantId: string, on: boolean): Promise<boolean> {
  const { error } = await supabase.rpc('set_osek_patur_emails', { p_tenant_id: tenantId, p_on: on });
  if (error) throw error;
  return on;
}
