import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { PLATFORM_HQ_SUBDOMAIN } from "./email-dist/platformPlan.js";

/**
 * Trial studios show as leads in HQ (25 Dec 2026). A studio that starts the free trial becomes
 * a lead in HQ (OpalSwift's own studio), stage "trial_booked"; when it first pays it becomes
 * "won" (its HQ client is made then, platform-hq-ledger.ts).
 *
 * Sent nothing: no follow-up date, offering or trial class is set, and enrol-reminder-send
 * leaves out every lead in platform_hq_leads. Recording never stops a sign-up or a payment:
 * a failure is logged and the sign-up stands.
 */
export interface TrialLeadInput {
  studioTenantId: string;
  studioName: string;
  subdomain: string;
  ownerName: string;
  email: string | null;
  trialEndsAt: string;
  /** The ?from= tag from the sign-up link, saved as the lead's campaign so HQ can see it. */
  campaign?: string | null;
}

async function hqTenantId(service: SupabaseClient): Promise<string | null> {
  const { data } = await service.from("tenants").select("id").eq("subdomain", PLATFORM_HQ_SUBDOMAIN).maybeSingle();
  return (data as { id?: string } | null)?.id ?? null;
}

/** Pure: the lead's row in HQ. */
export function trialLeadRow(hqId: string, input: TrialLeadInput) {
  return {
    tenant_id: hqId,
    name: input.ownerName.trim() || input.studioName.trim() || "Studio",
    email: input.email?.trim() || null,
    company: input.studioName.trim() || null,
    channel: "website",
    stage: "trial_booked",
    marketing_consent: false,
    note: `Free trial: ${input.subdomain}.opalswift.com, ends ${input.trialEndsAt.slice(0, 10)}`,
    campaign: input.campaign?.trim() || null,
  };
}

/** Adds the trial studio as an HQ lead, once. */
export async function addTrialLead(service: SupabaseClient, input: TrialLeadInput): Promise<void> {
  try {
    const hqId = await hqTenantId(service);
    if (!hqId || hqId === input.studioTenantId) return;
    const { data: known } = await service.from("platform_hq_leads").select("lead_id").eq("tenant_id", input.studioTenantId).maybeSingle();
    if (known) return;
    const { data: lead, error } = await service.from("leads").insert(trialLeadRow(hqId, input)).select("id").single();
    if (error || !lead?.id) throw error ?? new Error("HQ lead not saved");
    const { error: linkError } = await service
      .from("platform_hq_leads")
      .insert({ tenant_id: input.studioTenantId, hq_tenant_id: hqId, lead_id: lead.id });
    // Another request linked one first: take ours back.
    if (linkError) await service.from("leads").delete().eq("id", lead.id);
  } catch (err) {
    console.error("HQ leads: trial studio not added", input.studioTenantId, err);
  }
}

/** The studio paid: its HQ lead is won. */
export async function markTrialLeadWon(service: SupabaseClient, studioTenantId: string): Promise<void> {
  try {
    const { data: link } = await service.from("platform_hq_leads").select("lead_id").eq("tenant_id", studioTenantId).maybeSingle();
    const leadId = (link as { lead_id?: string } | null)?.lead_id;
    if (!leadId) return;
    await service.from("leads").update({ stage: "won", converted_at: new Date().toISOString() }).eq("id", leadId).neq("stage", "won");
  } catch (err) {
    console.error("HQ leads: lead not marked won", studioTenantId, err);
  }
}

/** Lead ids that are trial studios: never sent a lead email. */
export async function trialLeadIds(service: SupabaseClient, hqTenantId: string): Promise<Set<string>> {
  const { data, error } = await service.from("platform_hq_leads").select("lead_id").eq("hq_tenant_id", hqTenantId);
  if (error) throw error;
  return new Set(((data ?? []) as Array<{ lead_id: string }>).map((r) => r.lead_id));
}
