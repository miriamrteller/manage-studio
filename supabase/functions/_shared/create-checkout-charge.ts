import { createServiceClient } from "./edge-runtime/supabase.ts";
import { resolveCheckoutSession } from "./checkout-session.ts";
import { getPaymentProviderForTenant, isOfflinePaymentProvider } from "./payments/index.ts";
import { cardPaymentOffered } from "./email-dist/providerPairing.js";
import { studioCardFacts } from "./payments/card-offered.ts";
import { isProviderNotConfiguredError } from "./payments/not-configured.ts";
import type { CheckoutChargePayload, ClassCouponResult } from "./email-dist/checkout.js";
import { ypayEnrolmentReturnUrls } from "./payments/ypay/enrolment-return.ts";
import { hasDiscount } from "./email-dist/classCharge.js";
import { currencyOf } from "./email-dist/currency.js";
import { BOOKING_LET_GO_ERROR } from "./email-dist/linkStopped.js";
import { confirmFreeBooking } from "./confirm-free-booking.ts";

export type CreateCheckoutChargeResult =
  | { ok: true; charge: CheckoutChargePayload; coupon?: ClassCouponResult | null }
  | { ok: false; error: string; status: number };

export async function createCheckoutCharge(
  req: Request,
  body: {
    offering_id: string;
    engagement_id: string;
    enrolment_token?: string;
    /** Term-priced class: monthly payments or the whole term up front. */
    pay_plan?: "monthly" | "upfront";
    /** Takbull: pay with Bit; on a phone the answer opens the Bit app. */
    pay_with?: "card" | "bit";
    is_mobile?: boolean;
    /** A coupon code the parent typed (classes). A bad code is reported, never an error. */
    coupon_code?: string;
    /** A booking with nothing to pay: confirm it now. */
    confirm_free?: boolean;
  },
): Promise<CreateCheckoutChargeResult> {
  const earlyService = createServiceClient();
  const { data: earlyEngagement } = await earlyService
    .from("engagements")
    .select("status, tenant_id, offering_id")
    .eq("id", body.engagement_id)
    .maybeSingle();

  if (
    earlyEngagement &&
    earlyEngagement.status !== "pending_payment" &&
    (earlyEngagement.status === "active" || earlyEngagement.status === "pending_waiver")
  ) {
    const { data: tenantRow } = await earlyService
      .from("tenants")
      .select("payment_provider, payment_provider_public_key, currency")
      .eq("id", earlyEngagement.tenant_id)
      .single();

    return {
      ok: true,
      charge: {
        clientSecret: null,
        paymentIntentId: null,
        publishableKey: tenantRow?.payment_provider_public_key ?? null,
        amountMinor: null,
        currency: currencyOf(tenantRow?.currency),
        paymentProvider: tenantRow?.payment_provider ?? "mock",
        mockCompleted: true,
        mockPending: false,
        alreadyPaid: true,
        pageUrl: null,
        pendingWebhook: false,
        billingMode: null,
        billingInterval: null,
      },
    };
  }

  const resolved = await resolveCheckoutSession(req, body);
  if (!resolved.ok) {
    return { ok: false, error: resolved.error, status: resolved.status };
  }

  const { session } = resolved;
  const { service, tenant } = session;
  // Shown to the parent as their own lines before paying.
  const discountFields = {
    ...(hasDiscount(session.discount)
      ? { listAmountMinor: session.listMinor, discounts: session.discount.lines }
      : {}),
    ...(session.couponsOffered ? { couponsOffered: true } : {}),
    // A booking paid by deposit: the rest, due on the day.
    ...(session.laterMinor > 0 ? { laterMinor: session.laterMinor } : {}),
  };

  // Pay at the studio: nothing to charge online. The place stays reserved
  // (pending_payment) until an admin records the payment.
  const payAtTheStudio = (onlinePaymentNotSetUp: boolean): CreateCheckoutChargeResult => ({
    ok: true,
    charge: {
      clientSecret: null,
      paymentIntentId: null,
      publishableKey: null,
      amountMinor: session.totalMinor,
      currency: session.currency,
      paymentProvider: "offline",
      mockCompleted: false,
      mockPending: false,
      pageUrl: null,
      pendingWebhook: false,
      alreadyPaid: false,
      billingMode: session.offering.billing_mode,
      billingInterval: session.offering.billing_interval,
      ...discountFields,
      offlineInstructions: tenant.offline_payment_instructions,
      onlinePaymentNotSetUp,
    },
    coupon: session.coupon,
  });

  // Nothing to pay (a free code, or a package at 0): the client confirms, with no card, whatever
  // way the studio takes money. Confirming works the price out again.
  if (session.freeToConfirm) {
    const confirmed = body.confirm_free === true
      ? await confirmFreeBooking(service, { tenantId: session.tenantId, engagementId: session.engagement.id })
      : null;
    if (confirmed !== null && confirmed !== "confirmed" && confirmed !== "already") {
      return { ok: false, error: BOOKING_LET_GO_ERROR, status: 409 };
    }
    return {
      ok: true,
      charge: {
        clientSecret: null,
        paymentIntentId: null,
        publishableKey: null,
        amountMinor: 0,
        currency: session.currency,
        paymentProvider: null,
        mockCompleted: false,
        mockPending: false,
        pageUrl: null,
        pendingWebhook: false,
        alreadyPaid: confirmed !== null,
        freeToConfirm: true,
        billingMode: session.offering.billing_mode,
        billingInterval: session.offering.billing_interval,
        ...discountFields,
      },
      coupon: session.coupon,
    };
  }
  if (body.confirm_free === true) {
    return { ok: false, error: "This booking still has something to pay", status: 409 };
  }

  if (isOfflinePaymentProvider(tenant.payment_provider)) return payAtTheStudio(false);
  // The studio switched card off (Settings > Online payments): pay the studio's own ways.
  if (!cardPaymentOffered(studioCardFacts(tenant), { kind: "checkout" })) return payAtTheStudio(false);

  const provider = await getPaymentProviderForTenant(service, session.tenantId);
  let result: Awaited<ReturnType<typeof provider.createCharge>>;
  try {
    result = await provider.createCharge({
      amountMinor: session.totalMinor,
      currency: session.currency,
      idempotencyKey: session.idempotencyKey,
      metadata: session.metadata,
      lineItem: { name: session.offering.name },
      ...(body.pay_with === "bit" ? { payWith: "bit" as const, isMobile: body.is_mobile === true } : { embed: true }),
      // Pages that send the client away (YPay; Takbull's Bit on a phone, and its card page when
      // it moves on) bring them back to /enrol/return/:id, which waits for our server and then
      // shows "Payment successful". Takbull once came back to /enrol/complete with no id, a page
      // that can't tell which payment it was (24 Dec 2026).
      ...(tenant.payment_provider === "ypay" || tenant.payment_provider === "takbull"
        ? { returnUrls: await ypayEnrolmentReturnUrls(service, session.tenantId, body.engagement_id) }
        : {}),
    });
  } catch (error) {
    // The studio picked online payment but has not connected it yet (no keys). The place stays
    // reserved as pending payment, exactly like pay-at-the-studio, and parents see a clear note
    // instead of an error. Any other failure is still an error.
    if (isProviderNotConfiguredError(error)) return payAtTheStudio(true);
    throw error;
  }

  if (result.emitSyncEvent) {
    const { applyMockSyncEvent } = await import("./payments/providers/mock.ts");
    await applyMockSyncEvent(service, result.emitSyncEvent, tenant.payment_provider);
  }

  const isMock = tenant.payment_provider === "mock";

  return {
    ok: true,
    charge: {
      clientSecret: result.clientSecret ?? null,
      paymentIntentId: result.providerPaymentRef,
      publishableKey: tenant.payment_provider_public_key,
      amountMinor: session.totalMinor,
      currency: session.currency,
      paymentProvider: tenant.payment_provider,
      mockCompleted: false,
      mockPending: isMock,
      pageUrl: result.pageUrl ?? null,
      pendingWebhook: result.pendingWebhook ?? false,
      alreadyPaid: false,
      billingMode: session.offering.billing_mode,
      billingInterval: session.offering.billing_interval,
      ...discountFields,
    },
    coupon: session.coupon,
  };
}
