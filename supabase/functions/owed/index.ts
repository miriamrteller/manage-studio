import { z } from "npm:zod@4.6.7";
import { handleOptions, internalError, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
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

  const auth = await requireAuthUser(req);
  if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status);

  const body = BodySchema.safeParse(await req.json().catch(() => ({})));
  if (!body.success) return jsonResponse({ error: "Invalid body" }, 400);

  const service = createServiceClient();
  const { data: profile } = await service
    .from("user_profiles")
    .select("tenant_id, role")
    .eq("id", auth.user.id)
    .single();
  if (!profile?.tenant_id) return jsonResponse({ error: "No studio" }, 403);
  const tenantId = profile.tenant_id as string;
  const isAdmin = Array.isArray(profile.role) && profile.role.includes("tenant_admin");
  const { data: tenant } = await service.from("tenants").select("currency").eq("id", tenantId).single();
  const currency = currencyOf(tenant?.currency);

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
    const items = [];
    for (const personId of asked ? [asked] : mine) {
      items.push(...(await loadOwedItems(service, { tenantId, currency, personId })));
    }
    return jsonResponse({ items });
  } catch (err) {
    return internalError("owed", err);
  }
}));
