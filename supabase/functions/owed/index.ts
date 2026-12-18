import { z } from "npm:zod@4.6.7";
import { handleOptions, internalError, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { loadOwedItems } from "../_shared/owed/load-owed.ts";
import { currencyOf } from "../_shared/email-dist/currency.js";

/**
 * What clients owe the studio: the whole studio, or one client. Finance > Owed to you,
 * a client's Owes box, the clients list and Home all read this, so they always agree,
 * and every amount comes from the same rules checkout and monthly billing charge with.
 */
const BodySchema = z.object({ person_id: z.string().guid().nullable().optional() });

Deno.serve(withMonitoring("owed", async (req) => {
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
  if (!profile?.tenant_id || !Array.isArray(profile.role) || !profile.role.includes("tenant_admin")) {
    return jsonResponse({ error: "tenant_admin role required" }, 403);
  }
  const tenantId = profile.tenant_id as string;
  const { data: tenant } = await service.from("tenants").select("currency").eq("id", tenantId).single();

  try {
    const items = await loadOwedItems(service, {
      tenantId,
      currency: currencyOf(tenant?.currency),
      personId: body.data.person_id ?? null,
    });
    return jsonResponse({ items });
  } catch (err) {
    return internalError("owed", err);
  }
}));
