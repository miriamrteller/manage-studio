/**
 * lead-trial-waiver — the signing step of a free trial class asked for on the
 * enquiry form (owner, 28 Nov 2026). See _shared/lead-trial.ts.
 *
 * Authorization: WaiverToken <token> — a lead trial link (payload.lid set).
 *
 * POST { action: "load" }
 *   -> { booked: true } once signed, else
 *      { booked: false, prefill: { who, name, date_of_birth, sender_name } }
 *      (what OpalSwift already knows; every field stays editable).
 *
 * POST { action: "start", who: "child" | "self", name, date_of_birth, language? }
 *   Finds or makes the people for the trial: the sender (by the link's email)
 *   and, for a child, the sender's family and the child. Remembers who comes on
 *   the lead (leads.trial_person_id) and returns what the signing form needs:
 *   -> { personId, isMinor, template, signerPrefill }
 *
 * accept-waiver records the signature and books the trial.
 */

import { corsHeaders, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { extractWaiverToken, verifyWaiverToken } from "../_shared/waiver-token.ts";
import { pickActiveConsentTemplate } from "../_shared/studio-legal.ts";
import { loadGuestSignerPrefill } from "../_shared/guest-signer-prefill.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { parseTrialParticipant, isMinorOn, townOf } from "./participant.ts";
import { parseClassReminders } from "../_shared/class-reminders.ts";
import { languageOf, parseLanguage, pickText } from "../_shared/email-dist/i18n/languages.js";

type Service = ReturnType<typeof createServiceClient>;

Deno.serve(withMonitoring("lead-trial-waiver", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    const rawToken = extractWaiverToken(req.headers.get("authorization"));
    if (!rawToken) return jsonResponse({ error: "Missing or invalid WaiverToken" }, 401);
    const service = createServiceClient();
    const token = await verifyWaiverToken(service, rawToken);
    if (!token || !token.lid) return jsonResponse({ error: "WaiverToken invalid or expired" }, 401);
    const tenantId = token.tid;
    const email = token.em.trim().toLowerCase();

    const { data: lead } = await service
      .from("leads")
      .select("id, name, email, child_name, child_birth_date, trial_person_id, trial_waiver_evidence_id")
      .eq("id", token.lid)
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (!lead || (lead.email ?? "").trim().toLowerCase() !== email) {
      return jsonResponse({ error: "Trial not found" }, 404);
    }
    if (lead.trial_waiver_evidence_id) return jsonResponse({ booked: true });

    const body = await req.json().catch(() => null) as Record<string, unknown> | null;

    if (body?.action === "load") {
      return jsonResponse({ booked: false, prefill: await loadPrefill(service, tenantId, lead) });
    }

    if (body?.action !== "start") return jsonResponse({ error: "Unknown action" }, 400);

    const parsed = parseTrialParticipant(body);
    if (!parsed.ok) return jsonResponse({ error: "invalid_participant", fields: parsed.invalid }, 400);
    const participant = parsed.value;

    const sender = await findOrCreateSender(service, tenantId, email, lead.name as string);
    let personId: string;
    if (participant.who === "self") {
      personId = sender.id;
      if (!sender.date_of_birth) {
        await service.from("people").update({ date_of_birth: participant.dateOfBirth })
          .eq("id", sender.id).eq("tenant_id", tenantId);
      }
    } else {
      const accountId = await findOrCreateFamily(service, tenantId, sender);
      personId = await findOrCreateChild(service, tenantId, accountId, participant.name, participant.dateOfBirth);
    }

    await service.from("leads").update({ trial_person_id: personId })
      .eq("id", lead.id).eq("tenant_id", tenantId);

    const template = await pickActiveConsentTemplate(service, tenantId, personId, parseLanguage(body.language));
    if (!template) return jsonResponse({ error: "No active consent template" }, 404);

    const signerPrefill = {
      ...(await loadGuestSignerPrefill(service, { tenantId, personId, tokenEmail: email })),
      // Owner, 2 Dec 2026: the address starts as the studio's town, editable.
      address: await studioTown(service, tenantId, parseLanguage(body.language)),
    };

    return jsonResponse({
      personId,
      isMinor: isMinorOn(participant.dateOfBirth),
      template: {
        id: template.id,
        version: template.version,
        name: template.name,
        language: template.language,
        content: template.content,
      },
      signerPrefill,
    });
  } catch (err) {
    console.error("[lead-trial-waiver]", err);
    return jsonResponse({ error: err instanceof Error ? err.message : "Internal error" }, 500);
  }
}));

interface LeadRow {
  id: string;
  name: string;
  child_name: string | null;
  child_birth_date: string | null;
  trial_person_id: string | null;
}

/** Who comes and their details: the person chosen before, else the form's answers. */
async function loadPrefill(service: Service, tenantId: string, lead: LeadRow) {
  if (lead.trial_person_id) {
    const { data: person } = await service
      .from("people")
      .select("name, date_of_birth, email")
      .eq("id", lead.trial_person_id)
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (person) {
      return {
        who: person.email ? "self" : "child",
        name: person.name ?? "",
        date_of_birth: person.date_of_birth ?? "",
        sender_name: lead.name,
      };
    }
  }
  return {
    who: "child",
    name: lead.child_name ?? "",
    date_of_birth: lead.child_birth_date ?? "",
    sender_name: lead.name,
  };
}

interface Sender {
  id: string;
  name: string;
  date_of_birth: string | null;
}

/** The person with the link's email (the oldest, if the studio has several), else a new one. */
async function findOrCreateSender(service: Service, tenantId: string, email: string, name: string): Promise<Sender> {
  const { data: found } = await service
    .from("people")
    .select("id, name, date_of_birth")
    .eq("tenant_id", tenantId)
    // Exact match, any case: _ and % in an address are literal, not wildcards.
    .ilike("email", email.replace(/[\\%_]/g, (c) => `\\${c}`))
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (found) return found as Sender;
  const { data: created, error } = await service
    .from("people")
    .insert({ tenant_id: tenantId, name: name.trim(), email, status: "active" })
    .select("id, name, date_of_birth")
    .single();
  if (error || !created) throw new Error(error?.message ?? "Failed to create the sender");
  return created as Sender;
}

/** The sender's family: the one they hold, else a new one with them as its holder. */
async function findOrCreateFamily(service: Service, tenantId: string, sender: Sender): Promise<string> {
  const { data: member } = await service
    .from("account_members")
    .select("account_id")
    .eq("tenant_id", tenantId)
    .eq("person_id", sender.id)
    .eq("role", "account_holder")
    .limit(1)
    .maybeSingle();
  if (member?.account_id) return member.account_id as string;

  const { data: held } = await service
    .from("accounts")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("person_id", sender.id)
    .limit(1)
    .maybeSingle();
  let accountId = held?.id as string | undefined;
  if (!accountId) {
    const { data: account, error } = await service
      .from("accounts")
      .insert({ tenant_id: tenantId, name: `${sender.name.trim()} family`, person_id: sender.id })
      .select("id")
      .single();
    if (error || !account) throw new Error(error?.message ?? "Failed to create the family");
    accountId = account.id as string;
  }
  const { error: memberError } = await service.from("account_members").insert({
    tenant_id: tenantId,
    account_id: accountId,
    person_id: sender.id,
    role: "account_holder",
    user_profile_id: null,
  });
  if (memberError) throw new Error(memberError.message);
  return accountId;
}

/** The family's child with this name (date of birth filled if missing), else a new child. */
async function findOrCreateChild(
  service: Service,
  tenantId: string,
  accountId: string,
  name: string,
  dateOfBirth: string,
): Promise<string> {
  const { data: kids } = await service
    .from("people")
    .select("id, name, date_of_birth")
    .eq("tenant_id", tenantId)
    .eq("account_id", accountId);
  const wanted = name.trim().toLowerCase();
  const same = (kids ?? []).find((k) => String(k.name ?? "").trim().toLowerCase() === wanted);
  if (same) {
    if (!same.date_of_birth) {
      await service.from("people").update({ date_of_birth: dateOfBirth })
        .eq("id", same.id).eq("tenant_id", tenantId);
    }
    return same.id as string;
  }
  const { data: child, error } = await service
    .from("people")
    .insert({ tenant_id: tenantId, name: name.trim(), date_of_birth: dateOfBirth, account_id: accountId, status: "active" })
    .select("id")
    .single();
  if (error || !child) throw new Error(error?.message ?? "Failed to create the child");
  return child.id as string;
}

/** The studio's town from its address (class_reminders.where_en / where_he), or null. */
async function studioTown(service: Service, tenantId: string, lang: string | null): Promise<string | null> {
  const { data } = await service.from("tenants").select("class_reminders").eq("id", tenantId).maybeSingle();
  const config = parseClassReminders((data as { class_reminders?: unknown } | null)?.class_reminders);
  return townOf(pickText({ en: config.where_en, he: config.where_he }, languageOf(lang)));
}
