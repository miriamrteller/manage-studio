import { jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { parseTakbullIpn } from "../_shared/payments/takbull/ipn.ts";
import { processPlatformBillingIpn } from "../_shared/payments/takbull/platform-billing.ts";
import { alertCardCheckRefundFailed } from "../_shared/payments/takbull/platform-alerts.ts";
import { isSetupChargeNotice, processSetupChargeIpn, runSetupOffers } from "../_shared/payments/takbull/platform-setup-offer.ts";
import { notifyOwnerSetup, setupOfferDeps } from "../_shared/payments/takbull/platform-setup-offer-send.ts";

/**
 * Takbull payment notice for OpalSwift's own orders (a studio paying for its plan, or its ₪1
 * Change card check, which is then refunded). A confirmed plan payment may also give the studio
 * a set-up offer place (platform-setup-offer.ts). Unsigned,
 * like takbull-ipn: processPlatformBillingIpn checks the order with Takbull using OpalSwift's
 * keys, and our amount, before anything is recorded or a card is saved.
 *
 * Answers: 2xx when handled; 400 when Takbull couldn't confirm it (Takbull retries); 404 for an
 * order we don't know. No JWT (Takbull can't send one): see config.toml.
 */
Deno.serve(withMonitoring("platform-billing-ipn", async (req) => {
  if (req.method !== "GET" && req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const ipn = parseTakbullIpn(req.url, req.method === "POST" ? await req.text() : "");
  if (!ipn.uniqId && !ipn.orderReference) return jsonResponse({ error: "Missing order" }, 400);

  const service = createServiceClient();
  // Set-up, help and offer charges on the saved card (sp_, hp_, so_): their own rows.
  if (isSetupChargeNotice(ipn)) {
    const setup = await processSetupChargeIpn(service, ipn, setupOfferDeps(service));
    const code = setup.status === "unknown_order" ? 404 : setup.status === "unverified" ? 400 : 200;
    return jsonResponse({ received: code === 200, ...setup }, code);
  }
  const result = await processPlatformBillingIpn(service, ipn, {
    alert: alertCardCheckRefundFailed,
    onPaid: async ({ tenantId, setupAgorot, helpParts }) => {
      // Set-up paid with the plan: both are confirmed, so OpalSwift arranges the session.
      if (setupAgorot > 0) await notifyOwnerSetup(service, { type: "setup_paid_with_plan", tenantId, amountAgorot: setupAgorot });
      // Help parts paid with the plan: the same, one short session per part.
      if (helpParts.length) await notifyOwnerSetup(service, { type: "help_paid", tenantId, parts: helpParts, later: false });
      // A first real payment may earn one of the set-up offer places.
      await runSetupOffers(service, setupOfferDeps(service));
    },
  });
  switch (result.status) {
    case "unknown_order":
      return jsonResponse({ received: false, ...result }, 404);
    case "unverified":
      return jsonResponse({ received: false, ...result }, 400);
    default:
      return jsonResponse({ received: true, ...result });
  }
}));
