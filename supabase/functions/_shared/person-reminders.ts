import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { personGetsReminders } from "./email-dist/personStatus.js";

/**
 * True when this pupil / client is active. Automatic reminders for a place or order that was
 * never used stop once the studio makes the person inactive or withdrawn (owner, 22 Dec 2026).
 * Checked on the pupil, not the parent: a brother or sister who is still active keeps theirs.
 */
export async function personGetsAutomaticReminders(
  service: SupabaseClient,
  tenantId: string,
  personId: string | null | undefined,
): Promise<boolean> {
  if (!personId) return true;
  const { data, error } = await service
    .from("people")
    .select("status")
    .eq("tenant_id", tenantId)
    .eq("id", personId)
    .maybeSingle();
  // A failed read must not chase anyone by mistake: skip this run, try again next run.
  if (error) return false;
  return personGetsReminders((data?.status as string | null | undefined) ?? null);
}
