import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";

/**
 * A studio that changed its web address keeps its old one forwarding (owner, 23 Dec 2026):
 * old lead email addresses, website forms and sign-in links still name the old subdomain.
 * Returns the studio's current subdomain for an old one, or the subdomain as given.
 */
export async function currentSubdomain(service: SupabaseClient, subdomain: string): Promise<string> {
  const given = subdomain.trim().toLowerCase();
  if (!given) return given;
  const { data: current } = await service.from("tenants").select("id").eq("subdomain", given).maybeSingle();
  if (current) return given;
  try {
    const { data: moved } = await service.rpc("current_subdomain_for", { p_subdomain: given });
    return typeof moved === "string" && moved ? moved : given;
  } catch {
    return given; // No answer: look the subdomain up as given (unknown studio).
  }
}
