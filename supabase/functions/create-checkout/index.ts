import { isDatabaseFailure } from "../_shared/edge-runtime/must-read.ts";
import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createCheckoutCharge } from "../_shared/create-checkout-charge.ts";
import { withMonitoring } from "../_shared/monitoring.ts";

interface CreateCheckoutBody {
  offering_id: string;
  engagement_id: string;
  enrolment_token?: string;
  pay_with?: "card" | "bit";
  pay_plan?: "monthly" | "upfront";
  is_mobile?: boolean;
  coupon_code?: string;
  /** A booking with nothing to pay: confirm it. */
  confirm_free?: boolean;
}

Deno.serve(withMonitoring("create-checkout", async (req) => {
  const options = handleOptions(req);
  if (options) return options;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const body = (await req.json()) as CreateCheckoutBody;
    if (!body.offering_id || !body.engagement_id) {
      return jsonResponse({ error: "offering_id and engagement_id are required" }, 400);
    }

    const result = await createCheckoutCharge(req, {
      offering_id: body.offering_id,
      engagement_id: body.engagement_id,
      enrolment_token: body.enrolment_token,
      pay_with: body.pay_with === "bit" ? "bit" : undefined,
      ...(body.pay_plan === "monthly" || body.pay_plan === "upfront" ? { pay_plan: body.pay_plan } : {}),
      is_mobile: body.is_mobile === true,
      ...(typeof body.coupon_code === "string" ? { coupon_code: body.coupon_code } : {}),
      ...(body.confirm_free === true ? { confirm_free: true } : {}),
    });
    if (!result.ok) {
      return jsonResponse({ error: result.error }, result.status);
    }

    const { charge, coupon } = result;
    return jsonResponse({
      clientSecret: charge.clientSecret,
      paymentIntentId: charge.paymentIntentId,
      publishableKey: charge.publishableKey,
      amountMinor: charge.amountMinor,
      currency: charge.currency,
      paymentProvider: charge.paymentProvider,
      mockCompleted: charge.mockCompleted,
      mockPending: charge.mockPending,
      pageUrl: charge.pageUrl,
      pendingWebhook: charge.pendingWebhook,
      alreadyPaid: charge.alreadyPaid,
      offlineInstructions: charge.offlineInstructions ?? null,
      onlinePaymentNotSetUp: charge.onlinePaymentNotSetUp ?? false,
      billingMode: charge.billingMode ?? null,
      billingInterval: charge.billingInterval ?? null,
      ...(charge.listAmountMinor != null ? { listAmountMinor: charge.listAmountMinor } : {}),
      ...(charge.discounts ? { discounts: charge.discounts } : {}),
      ...(charge.couponsOffered ? { couponsOffered: true } : {}),
      ...(charge.freeToConfirm ? { freeToConfirm: true } : {}),
      ...(charge.laterMinor ? { laterMinor: charge.laterMinor } : {}),
      ...(coupon ? { coupon } : {}),
    });
  } catch (error) {
    console.error("[create-checkout]", error);
    // The database's own words mean nothing to a family.
    if (isDatabaseFailure(error)) return jsonResponse({ error: "Something went wrong. Please try again." }, 500);
    return jsonResponse(
      { error: error instanceof Error ? error.message : "Internal error" },
      500,
    );
  }
}));
