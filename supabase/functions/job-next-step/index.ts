/**
 * job-next-step
 *
 * From a JOB contract signing link on /enrol/complete (signed or not yet:
 * signing never blocks payment), tells the page where to send the client:
 * the deposit pay page (/pay/:token) while the deposit is unpaid, otherwise
 * the client portal. The pay link is looked up
 * here from the job's accepted quote — never taken from the URL.
 *
 * Authorization: WaiverToken <token> (the same signing link; no session)
 * Body: { engagementId } — must be the token's own engagement.
 *
 * Responses:
 *   200 { next: "pay_deposit", payPath, amountMinor, currency }
 *   200 { next: "portal", portalPath, signInPath?, reason: "deposit_paid" | "no_deposit" }
 *       signInPath ("/signin#t=…", #1317): within AFTER_SIGN_WINDOW_MINUTES of the signature, a
 *       10-minute, one-time sign-in link for
 *       the token's email's own CLIENT login at this studio (never staff, an owner or another
 *       studio's login: ensureClientLogin refuses those), at most AFTER_SIGN_SIGN_INS_PER_DAY
 *       a day per job. Left out when none may be made: the page then offers the sign-in page.
 *   401 invalid/expired token · 403 token for another job / email mismatch
 *   404 not a job (dance waivers never call this)
 */
import { corsHeaders, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { extractWaiverToken, verifyWaiverToken } from "../_shared/waiver-token.ts";
import { resolveAllowedTokenRecipientEmails } from "../_shared/token-recipient.ts";
import {
  AFTER_SIGN_LINK_TTL_SECONDS,
  AFTER_SIGN_SIGN_INS_PER_DAY,
  type NextStepRequest,
  resolveJobNextStep,
} from "../_shared/jobs/booking-next-steps.ts";
import { clientSignInPath, ensureClientLogin, newClientSignInLink } from "../_shared/client-login.ts";
import { withMonitoring } from "../_shared/monitoring.ts";

Deno.serve(withMonitoring("job-next-step", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    const rawToken = extractWaiverToken(req.headers.get("authorization"));
    if (!rawToken) return jsonResponse({ error: "Missing or invalid WaiverToken" }, 401);

    const service = createServiceClient();
    const payload = await verifyWaiverToken(service, rawToken);
    if (!payload) return jsonResponse({ error: "WaiverToken invalid or expired" }, 401);

    const body = (await req.json().catch(() => null)) as { engagementId?: unknown } | null;
    const requestedEngagementId = typeof body?.engagementId === "string" ? body.engagementId : "";
    const tenantId = payload.tid;

    const step = await resolveJobNextStep({
      loadJob: async (engagementId) => {
        const { data: job } = await service
          .from("job_details")
          .select("engagement_id")
          .eq("tenant_id", tenantId)
          .eq("engagement_id", engagementId)
          .maybeSingle();
        if (!job) return null;
        const { data: eng } = await service
          .from("engagements")
          .select("person_id, waiver_evidence_id")
          .eq("tenant_id", tenantId)
          .eq("id", engagementId)
          .maybeSingle();
        if (!eng) return null;
        let signedAt: string | null = null;
        if (eng.waiver_evidence_id) {
          const { data: evidence, error: evidenceError } = await service
            .from("waiver_evidence")
            .select("created_at")
            .eq("tenant_id", tenantId)
            .eq("id", eng.waiver_evidence_id as string)
            .maybeSingle();
          // A failed read is "not just signed": no sign-in is made, the page offers the sign-in page.
          if (!evidenceError) signedAt = (evidence?.created_at as string | null) ?? null;
        }
        return { personId: eng.person_id as string, signedAt };
      },
      allowedEmails: (engagementId, personId) =>
        resolveAllowedTokenRecipientEmails(service, { tenantId, engagementId, personId }),
      loadAcceptedQuoteResult: async (engagementId) => {
        const { data } = await service
          .from("quotes")
          .select("accepted_result")
          .eq("tenant_id", tenantId)
          .eq("engagement_id", engagementId)
          .eq("status", "accepted")
          .order("accepted_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        return (data?.accepted_result as { deposit_minor?: number; payment_request_ids?: unknown } | null) ?? null;
      },
      loadRequests: async (engagementId) => {
        const { data } = await service
          .from("job_payment_requests")
          .select("id, engagement_id, status, public_token, amount_minor, currency")
          .eq("tenant_id", tenantId)
          .eq("engagement_id", engagementId);
        return (data ?? []) as NextStepRequest[];
      },
      mintSignInPath: async (engagementId, email) => {
        const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const { count, error: countError } = await service
          .from("client_sign_in_links")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", tenantId)
          .eq("engagement_id", engagementId)
          .gte("created_at", since);
        if (countError || (count ?? 0) >= AFTER_SIGN_SIGN_INS_PER_DAY) return null;
        const login = await ensureClientLogin(service, { tenantId, email });
        if (!login.ok) return null;
        const token = await newClientSignInLink(service, {
          tenantId,
          userId: login.userId,
          engagementId,
          ttlSeconds: AFTER_SIGN_LINK_TTL_SECONDS,
        });
        return token ? clientSignInPath(token) : null;
      },
    }, { token: payload, requestedEngagementId });

    if (!step.ok) return jsonResponse({ error: step.code }, step.status);
    const { ok: _ok, ...rest } = step;
    return jsonResponse(rest);
  } catch (err) {
    console.error("[job-next-step]", err);
    return jsonResponse({ error: "Internal error" }, 500);
  }
}));
