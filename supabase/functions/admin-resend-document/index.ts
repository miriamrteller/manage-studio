import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { sendReceiptTestEmail } from "../_shared/payments/receipt-test-email.ts";
import {
  handleStudioReceiptAction,
  openReceiptLink,
  PaymentReceiptRequestSchema,
} from "../_shared/payments/payment-receipt.ts";
import { receiptFileLinks } from "../_shared/payments/receipt-copy.ts";

/**
 * The receipt box on every payment (owner, 24 Dec 2026), folded into this function because the
 * project is at its Edge Function limit (scripts/ci/edge-function-limit.mjs).
 *
 *   { action: "create", payment_id, email?, then }  Send receipt (then "email") or the quiet "make it now, send it later" link (then "later")
 *   { action: "send", payment_id, email?, to_client?, to_studio? }
 *                                             Send receipt by email (again if needed): "Email to client", "Email to me"
 *   { action: "whatsapp", payment_id }         the key for the WhatsApp link
 *   { action: "resolve_unsure", payment_id, found }
 *   { action: "open", token }                  public: where the WhatsApp link's receipt is
 *   { action: "file", payment_id }             Open receipt: a short-lived link to its file
 *   { action: "files", payment_ids }           Receipts for your accountant: links to every file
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
    .select("tenant_id, role, email")
    .eq("id", auth.user.id)
    .single();
  const roles = (profile?.role as string[] | null) ?? [];
  if (!profile?.tenant_id || !(roles.includes("tenant_admin") || roles.includes("super_admin"))) {
    return jsonResponse({ error: "tenant_admin role required" }, 403);
  }

  const tenantId = profile.tenant_id as string;
  if (parsed.data.action === "file" || parsed.data.action === "files") {
    const ids = parsed.data.action === "file" ? [parsed.data.payment_id] : parsed.data.payment_ids;
    const links = await receiptFileLinks(service, tenantId, ids);
    if (parsed.data.action === "files") return jsonResponse({ ok: true, files: links });
    return links[0] ? jsonResponse({ ok: true, url: links[0].url }) : jsonResponse({ ok: false, reason: "no_file" }, 404);
  }

  if (parsed.data.action === "test_email") {
    // Only to the admin pressing it, at their real address (a studio-key login keeps it on the profile).
    const result = await sendReceiptTestEmail(service, { tenantId, to: (profile.email as string | null) ?? auth.user.email });
    return jsonResponse(result, result.ok ? 200 : result.reason === "daily_limit" ? 429 : 409);
  }

  const result = await handleStudioReceiptAction(
    service,
    { tenantId, actorId: auth.user.id },
    parsed.data,
  );
  return jsonResponse(result, result.ok ? 200 : result.reason === "not_found" ? 404 : 409);
}));
