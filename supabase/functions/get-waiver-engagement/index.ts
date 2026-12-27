/**
 * get-waiver-engagement
 *
 * Returns engagement + active consent template for the guest waiver signing
 * page (/enrol/complete). Requires a valid WaiverToken in the Authorization
 * header — no Supabase session needed.
 *
 * Authorization: WaiverToken <token>
 *
 * Response:
 *   { personId, offeringId, tenantId, template: { id, version, name, content } }
 *   (version is a positive integer). Job contracts also carry isJob: true.
 *   signerPrefill: { full_name, email, phone } of the person the link was sent
 *   to. Never the ID number or address: those are typed by whoever signs.
 *   student: { name, dateOfBirth, childRequired } of the person the form is for,
 *   and className. The page shows who the form is for, and the child fields and
 *   the parent's tick when childRequired (the same rule accept-waiver enforces).
 */

import { corsHeaders, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import {
  pickActiveConsentTemplate,
} from "../_shared/studio-legal.ts";
import {
  extractWaiverToken,
  verifyWaiverTokenForForm,
} from "../_shared/waiver-token.ts";
import { resolveAllowedTokenRecipientEmails } from "../_shared/token-recipient.ts";
import { loadGuestSignerPrefill } from "../_shared/guest-signer-prefill.ts";
import { loadJobContractContext, renderJobContract } from "../_shared/job-contract.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { languageOf, parseLanguage } from "../_shared/email-dist/i18n/languages.js";
import { signerChildRequired } from "../_shared/email-dist/signerDetails.js";

Deno.serve(withMonitoring("get-waiver-engagement", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    const rawToken = extractWaiverToken(req.headers.get("authorization"));
    if (!rawToken) return jsonResponse({ error: "Missing or invalid WaiverToken" }, 401);

    const service = createServiceClient();
    const payload = await verifyWaiverTokenForForm(service, rawToken);
    if (!payload) return jsonResponse({ error: "WaiverToken invalid or expired" }, 401);

    // Load the engagement and verify it belongs to this token's tenant + engagement
    const { data: eng, error: engError } = await service
      .from("engagements")
      .select("id, person_id, offering_id, status, tenant_id, form_missing_since")
      .eq("id", payload.eid)
      .eq("tenant_id", payload.tid)
      .single();

    if (engError || !eng) {
      return jsonResponse({ error: "Engagement not found" }, 404);
    }

    // Job contracts (engagement with a job_details row): the active template
    // is the contract and merge fields are rendered from the job. Jobs stay
    // engagements.status='active' throughout, so "signed" is tracked by
    // waiver_evidence_id rather than status.
    const { data: tenantRow } = await service
      .from("tenants")
      .select("language_default")
      .eq("id", payload.tid)
      .maybeSingle();
    const language = languageOf(tenantRow?.language_default);
    const job = await loadJobContractContext(service, {
      tenantId: payload.tid,
      engagementId: eng.id as string,
      language,
    });

    if (job) {
      // isJob: the page continues to the deposit (job-next-step). Dance
      // responses stay exactly as they were.
      if (job.waiverEvidenceId) return jsonResponse({ alreadySigned: true, isJob: true }, 200);
      if (job.engagementStatus === "cancelled" || job.jobStatus === "cancelled") {
        return jsonResponse({ cancelled: true, isJob: true }, 200);
      }
    } else {
      // "Already signed" only when it was: a paid place kept past the deadline without a form
      // is active too, and still opens the form.
      const formStillOwed = eng.status === "active" && Boolean(eng.form_missing_since);
      if (eng.status === "active" && !formStillOwed) {
        return jsonResponse({ alreadySigned: true }, 200);
      }

      if (eng.status === "cancelled") {
        return jsonResponse({ cancelled: true }, 200);
      }

      if (eng.status !== "pending_waiver" && !formStillOwed) {
        return jsonResponse({ error: "Engagement is not pending waiver" }, 409);
      }
    }

    const tokenEmail = payload.em.trim().toLowerCase();
    const allowedEmails = await resolveAllowedTokenRecipientEmails(service, {
      tenantId: payload.tid,
      engagementId: eng.id as string,
      personId: eng.person_id as string,
    });
    if (!tokenEmail || !allowedEmails.has(tokenEmail)) {
      return jsonResponse({ error: "Token email mismatch" }, 401);
    }

    // The form opens even before the studio confirms its draft legal pack (owner rule: no blocks).

    // The active form for this participant (child or adult health declaration by age).
    // In the reader's app language when the studio has that version.
    const body = await req.json().catch(() => null) as { language?: unknown } | null;
    const template = await pickActiveConsentTemplate(
      service,
      payload.tid,
      eng.person_id as string,
      parseLanguage(body?.language),
    );

    if (!template) {
      return jsonResponse({ error: "No active consent template" }, 404);
    }

    // Only after the token, its email and the engagement have all checked out.
    const signerPrefill = await loadGuestSignerPrefill(service, {
      tenantId: payload.tid,
      personId: eng.person_id as string,
      tokenEmail,
    });

    // Who the form is for (a child when a parent signs). Without this the page could not show
    // the child fields, and accept-waiver refused the parent's signature.
    const [{ data: studentRow }, { data: offeringRow }] = await Promise.all([
      service
        .from("people")
        .select("name, date_of_birth")
        .eq("id", eng.person_id as string)
        .eq("tenant_id", payload.tid)
        .maybeSingle(),
      eng.offering_id
        ? service
          .from("offerings")
          .select("name")
          .eq("id", eng.offering_id as string)
          .eq("tenant_id", payload.tid)
          .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    const studentDob = (studentRow?.date_of_birth as string | null) ?? null;

    return jsonResponse({
      ...(job ? { isJob: true } : {}),
      student: {
        name: (studentRow?.name as string | null) ?? null,
        dateOfBirth: studentDob ? studentDob.slice(0, 10) : null,
        childRequired: signerChildRequired(studentDob),
      },
      className: (offeringRow?.name as string | null) ?? null,
      personId: eng.person_id as string,
      offeringId: eng.offering_id as string,
      tenantId: payload.tid,
      template: {
        id: template.id as string,
        version: template.version as number,
        name: template.name as string,
        language: template.language,
        content: job
          ? renderJobContract(template.content as string, job.fields)
          : (template.content as string),
      },
      signerPrefill,
    });
  } catch (err) {
    console.error("[get-waiver-engagement]", err);
    return jsonResponse(
      { error: err instanceof Error ? err.message : "Internal error" },
      500,
    );
  }
}));
