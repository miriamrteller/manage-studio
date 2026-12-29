/**
 * A lead's yes or no to news and offers (Communications Law §30A), in consent_records. The
 * latest row decides; leads.marketing_consent is only the quick flag shown in the Leads list.
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { readAllFor } from "../read-all.ts";

type ServiceClient = Pick<SupabaseClient, "from">;

export interface LeadConsentInput {
  tenantId: string;
  leadId: string;
  version: string;
  /** What they ticked, in the exact words shown. */
  items: Array<{ kind: string; wording: string }>;
  source: "inquiry" | "signup";
  ip: string | null;
  userAgent: string | null;
}

/** Record opt-ins as consent_records and set the lead's quick flag. Never fails the enquiry. */
export async function recordLeadMarketingConsent(service: ServiceClient, input: LeadConsentInput): Promise<boolean> {
  try {
    const rows = input.items.map((item) => ({
      tenant_id: input.tenantId,
      lead_id: input.leadId,
      kind: item.kind,
      granted: true,
      wording: item.wording,
      wording_version: input.version,
      source: input.source,
      ip_address: input.ip,
      user_agent: input.userAgent?.slice(0, 512) ?? null,
    }));
    const { error } = await service.from("consent_records").insert(rows);
    if (error) throw error;
    const { error: flagError } = await service.from("leads").update({ marketing_consent: true })
      .eq("tenant_id", input.tenantId).eq("id", input.leadId);
    if (flagError) throw flagError;
    return true;
  } catch (err) {
    console.error("lead marketing consent: not recorded", err);
    return false;
  }
}

/** Each lead's latest answer about news by email: true, false, or missing when never asked. */
export async function leadEmailNewsAnswers(
  service: ServiceClient,
  tenantId: string,
  leadIds: readonly string[],
): Promise<Map<string, boolean>> {
  const answers = new Map<string, boolean>();
  const rows = await readAllFor<{ lead_id: string; granted: boolean }>(leadIds, (ids, from, to) =>
    service
      .from("consent_records")
      .select("lead_id, granted, created_at")
      .eq("tenant_id", tenantId)
      .eq("kind", "marketing_email")
      .in("lead_id", ids)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to));
  for (const row of rows) {
    if (!answers.has(row.lead_id)) answers.set(row.lead_id, row.granted);
  }
  return answers;
}

/** Both spellings a lead's address may be stored in: as typed, and in small letters. */
function spellings(emails: readonly string[]): string[] {
  return [...new Set(emails.flatMap((e) => [e.trim(), e.trim().toLowerCase()]).filter(Boolean))];
}

/**
 * Of these addresses, the ones whose lead agreed to news by email: address in small letters →
 * lead id. When one address has several leads, a "no" on any of them wins.
 */
export async function leadsWhoAgreedToNews(
  service: ServiceClient,
  tenantId: string,
  emails: readonly string[],
): Promise<Map<string, string>> {
  const rows = await readAllFor<{ id: string; email: string }>(spellings(emails), (some, from, to) =>
    service.from("leads").select("id, email").eq("tenant_id", tenantId).in("email", some).order("id").range(from, to));
  const leads = rows.map((l) => ({ id: l.id, email: l.email.trim().toLowerCase() }));
  const answers = await leadEmailNewsAnswers(service, tenantId, leads.map((l) => l.id));
  const saidNo = new Set(leads.filter((l) => answers.get(l.id) === false).map((l) => l.email));
  const agreed = new Map<string, string>();
  for (const l of leads) {
    if (answers.get(l.id) === true && !saidNo.has(l.email) && !agreed.has(l.email)) agreed.set(l.email, l.id);
  }
  return agreed;
}
