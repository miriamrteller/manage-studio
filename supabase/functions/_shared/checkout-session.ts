import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { resolveOfferingPrice } from "./email-dist/pricing.js";
import { ensureBillingAccountForStudent } from "./ensure-billing-account.ts";
import { enrolmentFirstPayment, type EngagementDiscount } from "./email-dist/classCharge.js";
import { applyClassCoupon, studioHasClassCoupons, type ClassCouponResult } from "./payments/class-coupon.ts";
import { buildChargeMetadata } from "./payments/providers/mock.ts";
import type { ChargeMetadata } from "./payments/types.ts";
import { createServiceClient, requireAuthUser } from "./edge-runtime/supabase.ts";
import { resolveAllowedTokenRecipientEmails } from "./token-recipient.ts";
import { loadTermPrice, saveTermPlan } from "./payments/term-price.ts";
import type { PayPlan, TermPriceSnapshot } from "./email-dist/termPricing.js";
import { extractWaiverToken, verifyWaiverToken } from "./waiver-token.ts";
import { currencyOf } from "./email-dist/currency.js";
import { bookingPayment } from "./email-dist/packageBooking.js";
import { studioPayTextFor } from "./payments/pay-text.ts";

export interface CheckoutRequestBody {
  offering_id: string;
  engagement_id: string;
  enrolment_token?: string;
  /** Term-priced class: monthly payments (default) or the whole term up front. */
  pay_plan?: PayPlan;
  /** A coupon code the parent typed. A bad code never stops checkout: it is reported in `coupon`. */
  coupon_code?: string;
}

export interface ResolvedCheckoutSession {
  service: SupabaseClient;
  tenantId: string;
  authUserId: string | null;
  engagement: {
    id: string;
    tenant_id: string;
    person_id: string;
    offering_id: string;
    status: string;
    billing_account_id: string;
  };
  tenant: {
    currency: string | null;
    payment_provider: string;
    payment_provider_public_key: string | null;
    offline_payment_instructions: string | null;
    /** Settings > Online payments > "Card (online)" (tenants.takes_cards). */
    takes_cards: boolean;
  };
  offering: {
    id: string;
    tenant_id: string;
    /** The studio's name for it (the class or booking): the item line on the receipt. */
    name: string;
    price_minor: number;
    currency: string | null;
    billing_mode: string | null;
    billing_interval: string | null;
  };
  pretaxMinor: number;
  vatMinor: number;
  totalMinor: number;
  vatRate: number;
  currency: string;
  /** The class price before the automatic class discount. */
  listMinor: number;
  discount: EngagementDiscount;
  /** The studio has coupon codes for classes, so checkout offers a box to type one. */
  couponsOffered: boolean;
  /** The result of the coupon code in the request, if there was one. */
  coupon: ClassCouponResult | null;
  metadata: ChargeMetadata;
  idempotencyKey: string;
  /** Set for a term-priced class: the calculation and the plan this charge is for. */
  termPrice: TermPriceSnapshot | null;
  /**
   * A booking paid by deposit (offerings.booking_deposit): what is left after this payment,
   * due on the day of the booking. 0 when the full price is paid now.
   */
  laterMinor: number;
  /** A booking at a time with nothing to pay (a free code, or a package at 0): confirm, no card. */
  freeToConfirm: boolean;
}

type CheckoutError = { ok: false; status: number; error: string };
type CheckoutOk = { ok: true; session: ResolvedCheckoutSession };

export async function resolveCheckoutSession(
  req: Request,
  body: CheckoutRequestBody,
): Promise<CheckoutOk | CheckoutError> {
  if (!body.offering_id || !body.engagement_id) {
    return { ok: false, status: 400, error: "offering_id and engagement_id are required" };
  }

  const service = createServiceClient();
  const authHeader = req.headers.get("Authorization") ?? "";
  let tenantId: string | null = null;
  let authUserId: string | null = null;
  let tokenEmail: string | null = null;

  const bodyToken = typeof body.enrolment_token === "string" ? body.enrolment_token : null;
  const headerToken = extractWaiverToken(authHeader);
  const rawWaiverToken = headerToken ?? bodyToken;
  const verifiedToken = rawWaiverToken ? await verifyWaiverToken(service, rawWaiverToken) : null;

  if (authHeader.startsWith("Bearer ")) {
    const auth = await requireAuthUser(req);
    if (!("error" in auth)) {
      const { data: profile, error: profileError } = await service
        .from("user_profiles")
        .select("id, tenant_id")
        .eq("id", auth.user.id)
        .single();

      if (!profileError && profile?.tenant_id) {
        tenantId = profile.tenant_id as string;
        authUserId = profile.id as string;
      }
    }
  }

  if (!tenantId && !verifiedToken) {
    return { ok: false, status: 401, error: "Valid enrolment token is required" };
  }

  if (verifiedToken) {
    tenantId = verifiedToken.tid;
    tokenEmail = verifiedToken.em.toLowerCase();
    if (verifiedToken.eid !== body.engagement_id) {
      return { ok: false, status: 403, error: "Token does not match engagement" };
    }
  }

  if (!tenantId) {
    const { data: engagementForTenant, error: tenantLookupError } = await service
      .from("engagements")
      .select("tenant_id, status")
      .eq("id", body.engagement_id)
      .single();

    if (tenantLookupError || !engagementForTenant) {
      return { ok: false, status: 404, error: "Engagement not found" };
    }

    if (engagementForTenant.status !== "pending_payment") {
      return { ok: false, status: 403, error: "Engagement is not payable" };
    }

    tenantId = engagementForTenant.tenant_id as string;
  }

  const { data: engagement, error: engagementError } = await service
    .from("engagements")
    .select("id, tenant_id, person_id, offering_id, status, billing_account_id, pay_plan, discount_minor, first_discount_minor, discount_lines, own_monthly_minor, booked_starts_at")
    .eq("id", body.engagement_id)
    .single();

  if (engagementError || !engagement) {
    return { ok: false, status: 404, error: "Engagement not found" };
  }

  if (engagement.tenant_id !== tenantId || engagement.offering_id !== body.offering_id) {
    return { ok: false, status: 403, error: "Engagement does not match tenant or offering" };
  }

  const { data: tenant, error: tenantError } = await service
    .from("tenants")
    .select("currency, payment_provider, payment_provider_public_key, offline_payment_instructions, takes_cards")
    .eq("id", tenantId)
    .single();

  if (tenantError || !tenant) {
    return { ok: false, status: 404, error: "Tenant not found" };
  }

  if (engagement.status !== "pending_payment") {
    return { ok: false, status: 403, error: "Engagement is not payable" };
  }

  let billingAccountId = engagement.billing_account_id as string | null;
  if (!billingAccountId) {
    billingAccountId = await ensureBillingAccountForStudent(
      service,
      engagement.tenant_id as string,
      engagement.person_id as string,
    );
    const { error: linkError } = await service
      .from("engagements")
      .update({ billing_account_id: billingAccountId })
      .eq("id", body.engagement_id);
    if (linkError) {
      return { ok: false, status: 500, error: "Failed to link billing account" };
    }
  }

  if (verifiedToken && verifiedToken.tid !== engagement.tenant_id) {
    return { ok: false, status: 403, error: "Token tenant mismatch" };
  }

  if (verifiedToken) {
    const allowedEmails = await resolveAllowedTokenRecipientEmails(service, {
      tenantId: engagement.tenant_id as string,
      engagementId: engagement.id as string,
      personId: engagement.person_id as string,
    });
    if (!tokenEmail || !allowedEmails.has(tokenEmail)) {
      return { ok: false, status: 403, error: "Token email mismatch" };
    }
  } else if (authUserId) {
    const { data: profile } = await service
      .from("user_profiles")
      .select("tenant_id")
      .eq("id", authUserId)
      .maybeSingle();
    if (!profile || profile.tenant_id !== engagement.tenant_id) {
      return { ok: false, status: 403, error: "Unauthorized for engagement tenant" };
    }
  }

  const { data: offering, error: offeringError } = await service
    .from("offerings")
    .select("id, tenant_id, name, price_minor, currency, billing_mode, billing_interval, offering_type, booking_deposit, deposit_percent")
    .eq("id", body.offering_id)
    .single();

  if (offeringError || !offering || offering.tenant_id !== tenantId) {
    return { ok: false, status: 404, error: "Offering not found" };
  }

  // Classes and bookings take coupon codes (not the hidden shop records).
  const takesCoupons = offering.offering_type === "class" || offering.offering_type === "appointment";
  let couponsOffered = false;
  let coupon: ClassCouponResult | null = null;
  let discountRow: Record<string, unknown> = engagement;
  if (takesCoupons) {
    couponsOffered = await studioHasClassCoupons(service, tenantId);
    if (couponsOffered && typeof body.coupon_code === "string" && body.coupon_code.trim()) {
      coupon = await applyClassCoupon(service, engagement.id as string, body.coupon_code);
      if (coupon.ok) {
        const { data: fresh } = await service
          .from("engagements")
          .select("discount_minor, first_discount_minor, discount_lines, own_monthly_minor")
          .eq("id", engagement.id)
          .single();
        if (fresh) discountRow = fresh;
      }
    }
  }

  // Term pricing: what is paid now depends on the plan; the calculation is kept on the enrolment.
  let termPrice: TermPriceSnapshot | null = null;
  const loadedTerm = await loadTermPrice(service, body.engagement_id);
  if (loadedTerm) {
    const plan: PayPlan =
      body.pay_plan ?? ((engagement.pay_plan as PayPlan | null) === "upfront" ? "upfront" : "monthly");
    termPrice = await saveTermPlan(service, body.engagement_id, loadedTerm, plan);
  }

  const firstPayment = enrolmentFirstPayment({
    classPriceMinor: offering.price_minor as number,
    term: termPrice,
    discountRow,
  });
  // A booking at a time can take the package's deposit now and the rest on the booked day
  // (only with a booked time, so the rest is always owed somewhere).
  const payment = bookingPayment(
    offering,
    resolveOfferingPrice({ price_minor: firstPayment.amountMinor }).totalMinor,
    Boolean(engagement.booked_starts_at),
  );
  const pricing = payment.laterMinor > 0
    ? resolveOfferingPrice({ price_minor: payment.nowMinor })
    : resolveOfferingPrice({ price_minor: firstPayment.amountMinor });

  const currency = currencyOf(offering.currency, tenant.currency);
  const metadata = buildChargeMetadata({
    tenantId,
    engagementId: body.engagement_id,
    billingAccountId,
    offeringId: body.offering_id,
    personId: engagement.person_id as string,
    vatRate: pricing.vatRate,
    pretaxMinor: pricing.pretaxMinor,
    vatMinor: pricing.vatMinor,
    totalMinor: pricing.totalMinor,
    chargeType: "initial",
  });

  return {
    ok: true,
    session: {
      service,
      tenantId,
      authUserId,
      engagement: {
        id: engagement.id as string,
        tenant_id: engagement.tenant_id as string,
        person_id: engagement.person_id as string,
        offering_id: engagement.offering_id as string,
        status: engagement.status as string,
        billing_account_id: billingAccountId,
      },
      tenant: {
        currency: tenant.currency as string | null,
        payment_provider: tenant.payment_provider as string,
        payment_provider_public_key: tenant.payment_provider_public_key as string | null,
        // The studio's own words, unless it chose just its ways to pay (which the page lists
        // itself) or they repeat a way's text: the one rule, studioPayText.
        offline_payment_instructions: tenant.payment_provider === "offline"
          ? (await studioPayTextFor(service, tenantId)).ownWords
          : ((tenant.offline_payment_instructions as string | null) ?? null),
        takes_cards: tenant.takes_cards !== false,
      },
      offering: {
        id: offering.id as string,
        tenant_id: offering.tenant_id as string,
        name: offering.name as string,
        price_minor: offering.price_minor as number,
        currency: offering.currency as string | null,
        billing_mode: (offering.billing_mode as string | null) ?? null,
        billing_interval: (offering.billing_interval as string | null) ?? null,
      },
      pretaxMinor: pricing.pretaxMinor,
      vatMinor: pricing.vatMinor,
      totalMinor: pricing.totalMinor,
      vatRate: pricing.vatRate,
      currency,
      listMinor: firstPayment.listMinor,
      discount: firstPayment.discount,
      couponsOffered,
      coupon,
      metadata,
      idempotencyKey: `engagement-${body.engagement_id}-${pricing.totalMinor}-${currency}${termPrice ? `-${termPrice.plan}` : ""}`,
      termPrice,
      laterMinor: payment.laterMinor,
      freeToConfirm: offering.offering_type === "appointment" && Boolean(engagement.booked_starts_at) &&
        pricing.totalMinor === 0 && payment.laterMinor === 0,
    },
  };
}
