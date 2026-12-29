import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { startPlatformCardSetup } from "../_shared/payments/takbull/platform-billing.ts";
import { startPlatformCardCheck } from "../_shared/payments/takbull/platform-card-check.ts";
import { tenantReturnUrlFor } from "../_shared/tenant-url.ts";
import {
  acceptSetupOffer,
  buyHelpPartsLater,
  buySetupLater,
  declineSetupOffer,
  paySetupOffer,
} from "../_shared/payments/takbull/platform-setup-offer.ts";
import { setupOfferDeps } from "../_shared/payments/takbull/platform-setup-offer-send.ts";
import { parseHelpParts, parseSetupOfferChoice, SETUP_FOR_SALE } from "../_shared/email-dist/platformPlan.js";

/**
 * OpalSwift's own billing, step B2: a studio admin pays for the OpalSwift plan they chose,
 * { interval: "month" | "year", with_setup?: boolean, help_parts?: ("cards" | "data" | "offer")[] }. Opens a Takbull page of OpalSwift's own
 * account; the first payment saves the card (platform-billing-ipn confirms it with Takbull).
 * { action: "change_card" } instead opens a ₪1 check for a new card, refunded at once
 * (platform-card-check.ts). Answers { url } to open.
 * Set-up (platform-setup-offer.ts): { action: "buy_setup" } adds set-up later on the saved card,
 * { action: "buy_help", help_parts } adds help parts later the same way;
 * { action: "setup_offer", answer: "accept" | "decline" | "pay", managed_alone?: boolean,
 * choice?: "full" | "cards" | "data" | "offer" } answers the set-up offer (Pay needs the choice).
 * While SETUP_FOR_SALE is off, buy_setup and buy_help answer not_for_sale and a plan payment
 * includes set-up only for a studio holding a private offer that has it (platform_private_claims);
 * otherwise only the set-up offer sells a session.
 * Without OpalSwift's keys saved (the live site, until billing launches) it answers not_set_up.
 */
Deno.serve(withMonitoring("platform-billing-card", async (req) => {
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
  if (!profile?.tenant_id) return jsonResponse({ error: "Profile not found" }, 404);
  if (!Array.isArray(profile.role) || !profile.role.includes("tenant_admin")) {
    return jsonResponse({ error: "tenant_admin role required" }, 403);
  }

  const body = await req.json().catch(() => ({})) as {
    interval?: unknown;
    with_setup?: unknown;
    help_parts?: unknown;
    action?: unknown;
    answer?: unknown;
    managed_alone?: unknown;
    choice?: unknown;
  };
  const interval = body.interval === "year" ? "year" : "month";

  const tenantId = profile.tenant_id as string;
  if (!SETUP_FOR_SALE && (body.action === "buy_setup" || body.action === "buy_help")) {
    return jsonResponse({ ok: false, code: "not_for_sale", message: null }, 409);
  }
  if (body.action === "buy_setup") {
    const bought = await buySetupLater(service, tenantId, setupOfferDeps(service));
    if (bought.ok) return jsonResponse({ ok: true, status: bought.status });
    return jsonResponse({ ok: false, code: bought.code, message: bought.message ?? null }, bought.code === "declined" ? 402 : 409);
  }
  if (body.action === "buy_help") {
    const bought = await buyHelpPartsLater(service, tenantId, body.help_parts, setupOfferDeps(service));
    if (bought.ok) return jsonResponse({ ok: true, status: bought.status });
    return jsonResponse({ ok: false, code: bought.code, message: bought.message ?? null }, bought.code === "declined" ? 402 : 409);
  }
  if (body.action === "setup_offer") {
    const deps = setupOfferDeps(service);
    const managedAlone = typeof body.managed_alone === "boolean" ? body.managed_alone : null;
    const answer = body.answer === "pay"
      ? await paySetupOffer(service, tenantId, parseSetupOfferChoice(body.choice), deps)
      : body.answer === "decline"
      ? await declineSetupOffer(service, tenantId, managedAlone, deps)
      : body.answer === "accept"
      ? await acceptSetupOffer(service, tenantId, deps)
      : null;
    if (!answer) return jsonResponse({ error: "answer must be accept, decline or pay" }, 400);
    if (answer.ok) return jsonResponse({ ok: true, status: answer.status });
    const msg = "message" in answer ? answer.message ?? null : null;
    return jsonResponse({ ok: false, code: answer.code, message: msg }, answer.code === "declined" ? 402 : 409);
  }
  if (body.action === "change_card") {
    const check = await startPlatformCardCheck(service, { tenantId, returnBaseUrl: await tenantReturnUrlFor(service, tenantId, req.headers.get("origin")) });
    if (check.ok) return jsonResponse({ ok: true, url: check.url, amount_agorot: check.amountAgorot });
    const status = check.code === "no_plan" ? 409 : check.code === "not_set_up" ? 400 : 502;
    return jsonResponse({ ok: false, code: check.code, message: check.message ?? null }, status);
  }
  const result = await startPlatformCardSetup(service, {
    tenantId,
    returnBaseUrl: await tenantReturnUrlFor(service, tenantId, req.headers.get("origin")),
    interval,
    withSetup: SETUP_FOR_SALE && body.with_setup === true,
    withPrivateSetup: body.with_setup === true,
    helpParts: SETUP_FOR_SALE ? parseHelpParts(body.help_parts) : [],
  });
  if (result.ok) return jsonResponse({ ok: true, url: result.url, amount_agorot: result.amountAgorot });
  const status = result.code === "already_paid" ? 409 : result.code === "not_set_up" ? 400 : 502;
  return jsonResponse({ ok: false, code: result.code, message: result.message ?? null }, status);
}));
