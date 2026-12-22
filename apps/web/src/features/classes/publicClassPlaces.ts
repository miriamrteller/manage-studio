import { supabase } from '@/lib/supabase';

/** Places left on each of a studio's public classes, by class (offering) id. */
export async function fetchPublicClassPlaces(subdomain: string): Promise<Map<string, number>> {
  const { data, error } = await supabase.rpc('get_public_class_places', { p_subdomain: subdomain });
  if (error) throw error;
  const rows = (data ?? []) as Array<{ offering_id: string; places_left: number }>;
  return new Map<string, number>(rows.map((row) => [row.offering_id, row.places_left]));
}
