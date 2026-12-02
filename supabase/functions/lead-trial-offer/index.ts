/**
 * lead-trial-offer — the studio sends a free trial from a lead (owner, 2 Dec
 * 2026: the public form is an enquiry only; "with an option to which trial
 * class or classes"). Rules: _shared/trial-booking.ts.
 *
 * Authorization: Bearer <admin JWT> (tenant_admin of the lead's studio).
 *
 * POST { action: "status", leadIds: [...] }
 *   -> { classes: [{ id, en, he }], leads: { [leadId]: { canSend, interested, classes: [ClassTrialStatus] } } }
 * POST { action: "preview", leadId, offeringIds }
 *   -> { previews: [{ offeringId, subject, body }] } (the email each class would send)
 * POST { action: "send", leadId, offeringIds }
 *   Each class: a place on its next meeting -> booked and the trial link emailed;
 *   already sent -> emailed again; full -> the lead joins its waiting list.
 *   -> { results: [{ offeringId, outcome: "sent" | "waitlisted" | "failed" | <state refused> }], lead: {...} }
 */
import { z } from "npm:zod@4.6.7";
import { corsHeaders, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import {
  bookTrial,
  classTrialStatus,
  joinTrialWaitlist,
  leadTrialSummary,
  loadTrialData,
  TRIAL_LEAD_COLUMNS,
  trialClasses,
  type TrialData,
  type TrialLead,
} from "../_shared/trial-booking.ts";
import { previewTrialOffer, sendTrialOffer } from "../_shared/trial-send.ts";
import { classOptionLabel } from "../_shared/trial-reminders.ts";

const UUID = z.string().uuid();
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status"), leadIds: z.array(UUID).max(500) }),
  z.object({ action: z.literal("preview"), leadId: UUID, offeringIds: z.array(UUID).min(1).max(20) }),
  z.object({ action: z.literal("send"), leadId: UUID, offeringIds: z.array(UUID).min(1).max(20) }),
]);

function classList(data: TrialData, leadForm: unknown) {
  return trialClasses(data).map((id) => {
    const name = data.offerings.get(id)?.name ?? "";
    const label = data.config ? classOptionLabel(leadForm, data.config, id) : null;
    return { id, en: label?.en ?? name, he: label?.he ?? name };
  });
}

Deno.serve(withMonitoring("lead-trial-offer", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const jwt = (req.headers.get("authorization") ?? "").replace("Bearer ", "");
  if (!jwt) return jsonResponse({ error: "Missing authorization" }, 401);
  const service = createServiceClient();
  const { data: { user }, error: authError } = await service.auth.getUser(jwt);
  if (authError || !user) return jsonResponse({ error: "Unauthorized" }, 401);
  const { data: profile } = await service.from("user_profiles").select("tenant_id, role").eq("id", user.id).single();
  const roles = (profile?.role as string[] | null) ?? [];
  if (!profile?.tenant_id || (!roles.includes("tenant_admin") && !roles.includes("super_admin"))) {
    return jsonResponse({ error: "Forbidden" }, 403);
  }
  const tenantId = profile.tenant_id as string;

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await req.json());
  } catch {
    return jsonResponse({ error: "Invalid payload" }, 400);
  }

  try {
    const [data, tenantRow] = await Promise.all([
      loadTrialData(service, tenantId),
      service.from("tenants").select("lead_form").eq("id", tenantId).maybeSingle(),
    ]);
    const leadForm = (tenantRow.data as { lead_form?: unknown } | null)?.lead_form;
    const ids = body.action === "status" ? body.leadIds : [body.leadId];
    const leads: TrialLead[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const { data: rows, error } = await service
        .from("leads")
        .select(TRIAL_LEAD_COLUMNS)
        .eq("tenant_id", tenantId)
        .in("id", ids.slice(i, i + 100));
      if (error) throw error;
      leads.push(...((rows ?? []) as unknown as TrialLead[]));
    }

    if (body.action === "status") {
      const out: Record<string, ReturnType<typeof leadTrialSummary>> = {};
      for (const lead of leads) out[lead.id] = leadTrialSummary(data, lead);
      return jsonResponse({ classes: classList(data, leadForm), leads: out });
    }

    const lead = leads[0];
    if (!lead) return jsonResponse({ error: "Lead not found" }, 404);
    if (!lead.email) return jsonResponse({ error: "no_email" }, 409);
    const wanted = [...new Set(body.offeringIds)].filter((id) => trialClasses(data).includes(id));
    if (wanted.length === 0) return jsonResponse({ error: "no_class" }, 409);

    if (body.action === "preview") {
      const previews = [];
      for (const offeringId of wanted) {
        const status = classTrialStatus(data, lead, offeringId);
        if (!status.date || !["available", "sent", "booked"].includes(status.state)) continue;
        const text = await previewTrialOffer(service, { tenantId, leadId: lead.id, offeringId, date: status.date });
        if (text) previews.push({ offeringId, subject: text.subject, body: text.body });
      }
      return jsonResponse({ previews });
    }

    const results: Array<{ offeringId: string; outcome: string }> = [];
    for (const offeringId of wanted) {
      const status = classTrialStatus(data, lead, offeringId);
      const existing = data.trials.find((t) => t.lead_id === lead.id && t.offering_id === offeringId) ?? null;
      if (status.state === "full" || status.state === "waitlisted") {
        await joinTrialWaitlist(service, tenantId, { leadId: lead.id, offeringId, existing });
        results.push({ offeringId, outcome: "waitlisted" });
        continue;
      }
      if (!status.date || !["available", "sent", "booked"].includes(status.state)) {
        results.push({ offeringId, outcome: status.state });
        continue;
      }
      const trialId = status.state === "available"
        ? await bookTrial(service, tenantId, { leadId: lead.id, offeringId, date: status.date })
        : status.trialId!;
      const outcome = await sendTrialOffer(service, { tenantId, trialId });
      results.push({ offeringId, outcome: outcome === "sent" ? "sent" : "failed" });
    }
    // As with the other links: a New lead that was sent something is now Contacted
    // (signing the form moves it on to Trial booked).
    if (results.some((r) => r.outcome === "sent" || r.outcome === "waitlisted")) {
      await service.from("leads").update({ stage: "contacted" })
        .eq("id", lead.id).eq("tenant_id", tenantId).eq("stage", "new");
    }
    const fresh = await loadTrialData(service, tenantId);
    return jsonResponse({ results, lead: leadTrialSummary(fresh, lead) });
  } catch (err) {
    console.error("[lead-trial-offer]", err);
    return jsonResponse({ error: "Internal error" }, 500);
  }
}));
