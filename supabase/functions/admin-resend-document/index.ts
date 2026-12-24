import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import {
  handleStudioReceiptAction,
  openReceiptLink,
  PaymentReceiptRequestSchema,
} from "../_shared/payments/payment-receipt.ts";

/**
 * The receipt box on every payment (owner, 24 Dec 2026), folded into this function because the
 * project is at its Edge Function limit (scripts/ci/edge-function-limit.mjs).
 *
 *   { action: "create", payment_id, email?, then }  Send receipt (then "email") or the quiet "make it now, send it later" link (then "later")
 *   { action: "send", payment_id, email? }     Send receipt by email (again if needed)
 *   { action: "whatsapp", payment_id }         the key for the WhatsApp link
 *   { action: "resolve_unsure", payment_id, found }
 *   { action: "open", token }                  public: where the WhatsApp link's receipt is
 *
 * Everything but "open" needs a signed-in studio admin, and only reaches that studio's payments.
 */
Deno.serve(withMonitoring("admin-resend-document", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const parsed = PaymentReceiptRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonResponse({ error: "Invalid request body" }, 400);
  const service = createServiceClient();

  if (parsed.data.action === "open") {
    const found = await openReceiptLink(service, parsed.data.token);
    return found ? jsonResponse(found) : jsonResponse({ error: "not_found" }, 404);
  }

  const auth = await requireAuthUser(req);
  if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status);
  const { data: profile } = await service
    .from("user_profiles")
    .select("tenant_id, role")
    .eq("id", auth.user.id)
    .single();
  const roles = (profile?.role as string[] | null) ?? [];
  if (!profile?.tenant_id || !(roles.includes("tenant_admin") || roles.includes("super_admin"))) {
    return jsonResponse({ error: "tenant_admin role required" }, 403);
  }

  const result = await handleStudioReceiptAction(
    service,
    { tenantId: profile.tenant_id as string, actorId: auth.user.id },
    parsed.data,
  );
  return jsonResponse(result, result.ok ? 200 : result.reason === "not_found" ? 404 : 409);
}));
