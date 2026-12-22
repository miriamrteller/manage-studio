import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { takbullApiForPlatform, takbullApiForTenant } from "../_shared/payments/takbull/index.ts";
import { PlatformTakbullNotConnectedError, TakbullNotConnectedError } from "../_shared/payments/takbull/credentials.ts";
import { verifyTakbullConnection } from "../_shared/payments/takbull/verify.ts";
import type { TakbullOrderRequest } from "../_shared/payments/takbull/client.ts";

// TEMPORARY (22 Dec 2026), DEV ONLY: finds which field makes Takbull's sandbox answer
// "...not expected (500)" on GetTakbullPaymentPageRedirectUrl. Remove once answered.
const DEV_PROJECT_REF = "acmujrhavgbamdilzuew";
function isDevProject(): boolean {
  return (Deno.env.get("SUPABASE_URL") ?? "").includes(DEV_PROJECT_REF);
}
function probeOrders(): Array<{ step: string; order: TakbullOrderRequest }> {
  const base = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  const app = (Deno.env.get("APP_URL") ?? base).replace(/\/+$/, "");
  const ref = () => `probe-${crypto.randomUUID()}`;
  const minimal = { OrderTotalSum: 1, RedirectAddress: `${app}/enrol/complete` };
  const page = {
    ...minimal,
    CancelReturnAddress: `${app}/enrol/failed`,
    IPNAddress: `${base}/functions/v1/takbull-ipn`,
    DisplayType: "redirect" as const,
    PostProcessMethod: "0" as const,
    Language: "he" as const,
    Currency: "ILS" as const,
  };
  const customer = {
    ...page,
    CustomerFullName: "Test Parent",
    Customer: { CustomerFullName: "Test Parent", Email: "test@example.com" },
  };
  const deal = { ...customer, DealType: 1 as const };
  const products = { ...deal, Products: [{ ProductName: "Test", Description: "Test", Price: 1, Quantity: 1 }] };
  const doc320 = { ...products, CreateDocument: true, DocumentType: 320 };
  const doc400 = { ...products, CreateDocument: true, DocumentType: 400 };
  return [
    { step: "1 minimal (order_reference, OrderTotalSum, RedirectAddress)", order: { order_reference: ref(), ...minimal } },
    { step: "2 + page fields (Cancel, IPN, DisplayType, PostProcessMethod, Language, Currency)", order: { order_reference: ref(), ...page } },
    { step: "3 + customer", order: { order_reference: ref(), ...customer } },
    { step: "4 + DealType 1", order: { order_reference: ref(), ...deal } },
    { step: "5 + Products", order: { order_reference: ref(), ...products } },
    { step: "6 + CreateDocument, DocumentType 320", order: { order_reference: ref(), ...doc320 } },
    { step: "7 + CreateDocument, DocumentType 400", order: { order_reference: ref(), ...doc400 } },
  ] as Array<{ step: string; order: TakbullOrderRequest }>;
}

/**
 * "Test connection" for a studio's Takbull keys: a read-only GetDocumentSettings call with
 * the studio's own keys. It changes nothing in Takbull and doesn't need Takbull to be the
 * studio's provider yet (keys can be saved and checked before switching).
 * With { action: "status" } it only says whether keys are saved, and when (no Takbull call).
 * With { scope: "platform" } the platform owner tests OpalSwift's own keys (Platform → Billing).
 */
Deno.serve(withMonitoring("verify-takbull-credentials", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const auth = await requireAuthUser(req);
  if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status);

  const service = createServiceClient();
  const { data: profile } = await service
    .from("user_profiles")
    .select("tenant_id, role")
    .eq("id", auth.user.id)
    .single();
  // Read once; an empty or invalid body means "test the studio's keys".
  const body = await req.json().catch(() => ({})) as { action?: string; scope?: string };

  // { scope: "platform" }: the platform owner tests OpalSwift's own keys.
  if (body?.scope === "platform") {
    if (!Array.isArray(profile?.role) || !profile.role.includes("super_admin")) {
      return jsonResponse({ error: "platform owner only" }, 403);
    }
    try {
      const result = await verifyTakbullConnection(await takbullApiForPlatform(service));
      return jsonResponse({ ok: result.valid, provider: "takbull", ...result }, result.valid ? 200 : 502);
    } catch (err) {
      if (err instanceof PlatformTakbullNotConnectedError) {
        return jsonResponse({ ok: false, valid: false, code: "not_connected", message: err.message }, 400);
      }
      throw err;
    }
  }

  if (!profile?.tenant_id) return jsonResponse({ error: "Profile not found" }, 404);
  if (!Array.isArray(profile.role) || !profile.role.includes("tenant_admin")) {
    return jsonResponse({ error: "tenant_admin role required" }, 403);
  }

  // { action: "status" }: whether keys are saved and when, without calling Takbull.
  if (body?.action === "status") {
    const { data: tenant } = await service
      .from("tenants")
      .select("takbull_api_key_enc, takbull_api_secret_enc, takbull_credentials_updated_at")
      .eq("id", profile.tenant_id)
      .single();
    // Only whether the encrypted columns are filled; their contents never leave this function.
    const saved = tenant?.takbull_api_key_enc != null && tenant?.takbull_api_secret_enc != null;
    return jsonResponse({ ok: true, saved, saved_at: saved ? tenant?.takbull_credentials_updated_at ?? null : null });
  }

  // TEMPORARY, dev only: { action: "probe_payment_page" } (see probeOrders above).
  if (body?.action === "probe_payment_page") {
    if (!isDevProject()) return jsonResponse({ error: "dev only" }, 404);
    const api = await takbullApiForTenant(service, profile.tenant_id as string);
    const results: Array<{ step: string; ok: boolean; answer: string }> = [];
    for (const { step, order } of probeOrders()) {
      try {
        await api.getPaymentPageRedirectUrl(order);
        results.push({ step, ok: true, answer: "responseCode 0" });
      } catch (err) {
        results.push({ step, ok: false, answer: err instanceof Error ? err.message.slice(0, 200) : "error" });
      }
    }
    return jsonResponse({ ok: true, at: new Date().toISOString(), results });
  }

  try {
    const api = await takbullApiForTenant(service, profile.tenant_id as string);
    const result = await verifyTakbullConnection(api);
    return jsonResponse({ ok: result.valid, provider: "takbull", ...result }, result.valid ? 200 : 502);
  } catch (err) {
    if (err instanceof TakbullNotConnectedError) {
      return jsonResponse({ ok: false, valid: false, code: "not_connected", message: err.message }, 400);
    }
    throw err;
  }
}));
