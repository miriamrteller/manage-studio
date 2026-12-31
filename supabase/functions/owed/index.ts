import { z } from "npm:zod@4.6.7";
import { handleOptions, internalError, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { claimedUserId } from "../_shared/edge-runtime/tokenClaim.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { loadOwedItems } from "../_shared/owed/load-owed.ts";
import { currencyOf } from "../_shared/email-dist/currency.js";
import { handleAgent, isAgentRequest } from "./agent.ts";

/**
 * What clients owe the studio: the whole studio, or one client. A signed-in client gets only
 * their own family's lines. Finance > Owed to you,
 * a client's Owes box, the clients list and Home all read this, so they always agree,
 * and every amount comes from the same rules checkout and monthly billing charge with.
 *
 * AI assistant link: requests carrying X-Agent-Key come from a studio's private, read-only
 * Finance link (opalswift.com/api/agent/<key>) and go to agent.ts, which checks the key itself.
 * Folded in here because the project is at its Edge Function limit.
 */
const BodySchema = z.object({ person_id: z.string().guid().nullable().optional() });

/** The people a signed-in client may see: themselves and everyone in their family accounts. */
async function myPersonIds(
  service: ReturnType<typeof createServiceClient>,
  tenantId: string,
  userId: string,
): Promise<string[]> {
  const { data: memberships, error: memberError } = await service
    .from("account_members")
    .select("account_id")
    .eq("tenant_id", tenantId)
    .eq("user_profile_id", userId);
  if (memberError) throw memberError;
  const accountIds = (memberships ?? []).map((m) => m.account_id as string).filter(Boolean);
  let query = service.from("people").select("id").eq("tenant_id", tenantId);
  query = accountIds.length
    ? query.or(`user_profile_id.eq.${userId},account_id.in.(${accountIds.join(",")})`)
    : query.eq("user_profile_id", userId);
  const { data: people, error } = await query;
  if (error) throw error;
  return [...new Set((people ?? []).map((p) => p.id as string))];
}

interface Profile {
  tenant_id: string | null;
  role: string[] | null;
  tenant: { currency: string | null } | null;
}

async function readProfile(service: ReturnType<typeof createServiceClient>, userId: string): Promise<Profile | null> {
  const { data } = await service
    .from("user_profiles")
    .select("tenant_id, role, tenant:tenants!user_profiles_tenant_id_fkey(currency)")
    .eq("id", userId)
    .single();
  return data as unknown as Profile | null;
}

Deno.serve(withMonitoring("owed", async (req) => {
  if (isAgentRequest(req)) {
    try {
      return await handleAgent(req, createServiceClient());
    } catch (err) {
      return internalError("owed/agent", err);
    }
  }
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  // The sign-in check and the profile are asked for together (one wait, not two). The id in the
  // token only says whose profile to fetch ahead; it is used only once the check confirms it.
  const service = createServiceClient();
  const claimedId = claimedUserId(req);
  const profileAhead = claimedId ? readProfile(service, claimedId) : null;
  const [auth, ahead, rawBody] = await Promise.all([
    requireAuthUser(req),
    profileAhead,
    req.json().catch(() => ({})),
  ]);
  if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status);

  const body = BodySchema.safeParse(rawBody);
  if (!body.success) return jsonResponse({ error: "Invalid body" }, 400);

  const profile = claimedId === auth.user.id ? ahead : await readProfile(service, auth.user.id);
  if (!profile?.tenant_id) return jsonResponse({ error: "No studio" }, 403);
  const tenantId = profile.tenant_id as string;
  const isAdmin = Array.isArray(profile.role) && profile.role.includes("tenant_admin");
  const currency = currencyOf(profile.tenant?.currency);

  try {
    if (isAdmin) {
      const items = await loadOwedItems(service, { tenantId, currency, personId: body.data.person_id ?? null });
      return jsonResponse({ items });
    }
    // A parent or client (audit C15): only what they and their family owe, worked out by the same
    // rules as the studio's view, so the "still to pay" bar and the studio always agree.
    const mine = await myPersonIds(service, tenantId, auth.user.id);
    const asked = body.data.person_id ?? null;
    if (asked && !mine.includes(asked)) return jsonResponse({ error: "Not your family" }, 403);
    const each = await Promise.all(
      (asked ? [asked] : mine).map((personId) => loadOwedItems(service, { tenantId, currency, personId })),
    );
    // A month nobody recorded is the studio's to look at first (it may have been paid in cash): the
    // family hears of it by the studio's reminder, never from a bar in their account.
    return jsonResponse({ items: each.flat().filter((item) => item.kind !== "month_open") });
  } catch (err) {
    return internalError("owed", err);
  }
}));
