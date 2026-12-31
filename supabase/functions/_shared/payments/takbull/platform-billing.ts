import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { takbullPaymentPageUrl, type TakbullApi, type TakbullOrderRequest, type TakbullTransaction } from "./client.ts";
import { takbullApiForPlatform } from "./index.ts";
import type { TakbullIpn } from "./ipn.ts";
import { processCardCheckIpn, type RefundAlert } from "./platform-card-check.ts";
import { recordHqPayment } from "./platform-hq-ledger.ts";
import { PLAN_AFTER_CHARGE_COLUMNS, planAfterCharge, PLATFORM_ORDER_PREFIX, settleSavedPlanCharge } from "./platform-billing-settle.ts";
import { takbullOrderIsOurs, takbullOutcome } from "./process-ipn.ts";
import type { Language } from "../../email-dist/i18n/languages.js";
import { OPALSWIFT_RECEIPT_LANGUAGE } from "../../email-dist/receiptLanguage.js";
import { copy } from "../../email-dist/i18n/copy.js";
import {
  firstPaymentAgorot,
  helpPartsChargeAgorot,
  isLivePrice,
  joiningPriceEndsOn,
  monthOfDay,
  studioJoiningPrice,
  type JoiningPriceStep,
  launchOfferOverrideAgorot,
  parseHelpParts,
  setupCallCreditAgorot,
  nextPaymentDay,
  PLATFORM_TEST_AMOUNT_AGOROT,
  planStartDay,
  setupCharged,
  setupIncluded,
  type HelpPart,
  type PlanInterval,
  type PrivateOffer,
  founderShownStep,
} from "../../email-dist/platformPlan.js";
import { studioDate } from "../../email-dist/studioTime.js";
import { minorToMajor } from "../../email-dist/money.js";
import { formatCurrency } from "../../email-dist/format.js";

/**
 * OpalSwift's own billing of studios (docs/plans/TAKBULL-INTEGRATION.md, step B2): a studio
 * admin adds a card on a Takbull page of OpalSwift's own account. Takbull documents no card
 * save without a charge, so the card is saved with the first month's charge. Each attempt is a
 * platform_payments row; the order_reference is "pb_<row id>" so its notice can't be mistaken
 * for a studio's own payment.
 */

/** The test charge while OpalSwift's prices are not live (packages/shared/platformPlan.ts). */
export { PLATFORM_TEST_AMOUNT_AGOROT };
export { PLATFORM_ORDER_PREFIX };
/** Change card checks (platform_card_checks) use their own prefix. */
export const PLATFORM_CARD_CHECK_PREFIX = "pc_";

type Env = { get(k: string): string | undefined };
const env = (): Env | undefined => (globalThis as { Deno?: { env: Env } }).Deno?.env;

/** Where Takbull sends the notice for OpalSwift's own orders (the platform-billing-ipn function). */
export function platformBillingIpnUrl(): string {
  const supabaseUrl = env()?.get("SUPABASE_URL")?.trim();
  if (!supabaseUrl) throw new Error("SUPABASE_URL is not set: required for the Takbull notice URL");
  return `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/platform-billing-ipn`;
}

/** Pure: "MM/YY" from Takbull's token expiry, or null. */
export function cardExpiry(tx: Pick<TakbullTransaction, "cardTokenExpirationMonth" | "cardTokenExpirationYear">): string | null {
  const m = Number(tx.cardTokenExpirationMonth);
  const y = Number(tx.cardTokenExpirationYear);
  if (!(m >= 1 && m <= 12) || !Number.isFinite(y) || y <= 0) return null;
  return `${String(m).padStart(2, "0")}/${String(y % 100).padStart(2, "0")}`;
}

export interface StudioPayer {
  name: string;
  email: string | null;
  businessNumber: string | null;
}

/** The receipt line for the plan itself: yearly, monthly, or just "OpalSwift plan". */
export function planLine(language: Language, interval?: PlanInterval): string {
  return copy(language, interval === "year" ? "platform.plan_line_year" : interval === "month" ? "platform.plan_line_month" : "platform.plan_line");
}

/** The receipt line for one help part, in the receipt's language. */
export function helpPartLine(part: HelpPart, language: Language): string {
  return copy(language, `platform.help_part_${part}`);
}

/**
 * Pure: the order for OpalSwift's page. A regular card deal (the token comes back on every
 * approved card transaction), with OpalSwift's receipt issued by Takbull with the charge, in the
 * account's own default document type.
 */
export function buildPlatformCardOrder(input: {
  paymentId: string;
  amountAgorot: number;
  /** Part of amountAgorot that is the one-off set-up fee (its own line on the receipt). */
  setupAgorot?: number;
  /** Help parts paid with the plan (one receipt line each, at helpAgorot / parts). */
  helpParts?: readonly HelpPart[];
  helpAgorot?: number;
  /** Already taken off amountAgorot: what the studio paid for its set-up call (said on the plan's line). */
  setupCallAgorot?: number;
  interval?: PlanInterval;
  language: Language;
  payer: StudioPayer;
  documentType?: number;
  ipnUrl: string;
  successUrl: string;
  cancelUrl: string;
  /** Change card: a ₪1 check with its own line and order reference (platform-card-check.ts). */
  cardCheck?: boolean;
}): TakbullOrderRequest {
  const total = input.amountAgorot / 100;
  const setup = (input.setupAgorot ?? 0) / 100;
  const plan = planLine(input.language, input.interval);
  const line = input.setupCallAgorot
    ? copy(input.language, "platform.plan_line_less_call", { plan, amount: formatCurrency(input.setupCallAgorot, "ILS", input.language) })
    : plan;
  const setupLine = copy(input.language, "platform.setup_line");
  const checkLine = copy(input.language, "platform.card_check_line");
  const products = input.cardCheck
    ? [{ ProductName: checkLine, Description: checkLine, Price: total, Quantity: 1 }]
    : [{
      ProductName: line,
      Description: line,
      Price: minorToMajor(input.amountAgorot - (input.setupAgorot ?? 0) - (input.helpAgorot ?? 0)),
      Quantity: 1,
    }];
  if (!input.cardCheck && setup > 0) products.push({ ProductName: setupLine, Description: setupLine, Price: setup, Quantity: 1 });
  const parts = input.cardCheck ? [] : parseHelpParts(input.helpParts ?? []);
  if (parts.length && (input.helpAgorot ?? 0) > 0) {
    const each = minorToMajor((input.helpAgorot ?? 0) / parts.length);
    for (const part of parts) {
      const partLine = helpPartLine(part, input.language);
      products.push({ ProductName: partLine, Description: partLine, Price: each, Quantity: 1 });
    }
  }
  return {
    order_reference: `${input.cardCheck ? PLATFORM_CARD_CHECK_PREFIX : PLATFORM_ORDER_PREFIX}${input.paymentId}`,
    OrderTotalSum: total,
    RedirectAddress: input.successUrl,
    CancelReturnAddress: input.cancelUrl,
    IPNAddress: input.ipnUrl,
    DisplayType: "redirect",
    PostProcessMethod: "0",
    Language: input.language,
    Currency: "ILS",
    CustomerFullName: input.payer.name,
    Customer: {
      CustomerFullName: input.payer.name,
      ...(input.payer.email ? { Email: input.payer.email } : {}),
      ...(input.payer.businessNumber ? { IdentityNumber: input.payer.businessNumber } : {}),
    },
    DealType: 1,
    CreateDocument: true,
    ...(input.documentType ? { DocumentType: input.documentType } : {}),
    Products: products,
  };
}

export type StartCardResult =
  | { ok: true; url: string; paymentId: string; amountAgorot: number }
  | { ok: false; code: "already_paid" | "not_set_up" | "takbull_error"; message?: string };

/** The studio's name, email and business number for OpalSwift's receipt (from its legal details), and that receipt's language. */
export async function loadStudioPayer(service: SupabaseClient, tenantId: string): Promise<{ payer: StudioPayer; language: Language }> {
  const { data } = await service
    .from("tenants")
    .select("name, contact_email, legal_profile")
    .eq("id", tenantId)
    .single();
  const profile = (data?.legal_profile ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    payer: {
      name: text(profile.legal_name) ?? text(data?.name) ?? "Studio",
      email: text(profile.email) ?? text(data?.contact_email),
      businessNumber: text(profile.business_number),
    },
    language: OPALSWIFT_RECEIPT_LANGUAGE,
  };
}

export interface FirstPlanPrice {
  /** A price the platform owner set for this studio, in agorot. */
  ownOverride: number | null;
  /** The January launch price, or the founder place's, or null: the normal price. */
  joining: JoiningPriceStep | null;
  /** The founder place that gave that price, when one did. */
  offer: PrivateOffer | null;
}

/**
 * What this studio pays if it chooses a plan today. The one server read of it: "Pay"
 * charges it and the trial emails state it, so an email never names another price.
 */
export async function studioFirstPlanPrice(
  service: SupabaseClient,
  input: { tenantId: string; today: string; trialEndsAt: string | null; joiningPrices?: readonly JoiningPriceStep[] },
): Promise<FirstPlanPrice> {
  // A read that fails stops here: "not known" is not "no price of its own" or "never paid".
  const { data: sub, error: subError } = await service
    .from("studio_subscriptions")
    .select("monthly_amount_agorot, joining_price_until")
    .eq("tenant_id", input.tenantId)
    .maybeSingle();
  if (subError) throw subError;
  // A price the platform owner set for this studio wins. An earlier joining price never carries
  // over: a studio that comes back gets the joining price of the day it comes back.
  const ownOverride = !sub?.joining_price_until && Number(sub?.monthly_amount_agorot) > 0 ? Number(sub?.monthly_amount_agorot) : null;
  const { data: paidBefore, error: paidError } = await service
    .from("platform_payments")
    .select("id")
    .eq("tenant_id", input.tenantId)
    .eq("status", "succeeded")
    .eq("live_price", true)
    .limit(1);
  if (paidError) throw paidError;
  const { data: tenant, error: tenantError } = await service.from("tenants").select("signup_trial_ends_at").eq("id", input.tenantId).maybeSingle();
  if (tenantError) throw tenantError;
  const { data: privateRows, error: privateError } = await service.rpc("private_offer_for_studio", { p_tenant_id: input.tenantId });
  if (privateError) throw privateError;
  const held = ((privateRows ?? []) as PrivateOffer[])[0] ?? null;
  const joining = studioJoiningPrice({
    today: input.today,
    trialEndsAt: input.trialEndsAt,
    signupTrialEndsAt: (tenant?.signup_trial_ends_at as string | null | undefined) ?? null,
    hadPlanBefore: (paidBefore ?? []).length > 0,
    monthlyAmountAgorot: sub?.monthly_amount_agorot ?? null,
    joiningPriceUntil: sub?.joining_price_until ?? null,
    privateMonthlyAgorot: held?.monthly_agorot ?? null,
  }, { steps: input.joiningPrices });
  return { ownOverride, joining, offer: held && joining?.monthlyAgorot === held.monthly_agorot ? held : null };
}

/**
 * "Pay": the studio chose a plan (monthly or yearly, with set-up or not). Records a pending
 * payment and opens a Takbull page of OpalSwift's account for exactly that amount
 * (platformPlan.ts; ₪1 test amounts until prices are live). The paid period starts today, or
 * when the free trial ends if that is later. A period already paid is not charged again.
 */
export async function startPlatformCardSetup(
  service: SupabaseClient,
  input: {
    tenantId: string;
    returnBaseUrl: string;
    now?: Date;
    interval?: PlanInterval;
    withSetup?: boolean;
    helpParts?: readonly HelpPart[];
  },
  deps: { api?: TakbullApi; joiningPrices?: readonly JoiningPriceStep[] } = {},
): Promise<StartCardResult> {
  let api: TakbullApi;
  try {
    api = deps.api ?? (await takbullApiForPlatform(service));
  } catch {
    return { ok: false, code: "not_set_up" };
  }
  const { data: tenant, error: tenantError } = await service.from("tenants").select("trial_ends_at").eq("id", input.tenantId).maybeSingle();
  if (tenantError) throw tenantError;
  const trialEndsAt = typeof tenant?.trial_ends_at === "string" ? tenant.trial_ends_at : null;
  const trialEnd = trialEndsAt ? studioDate(new Date(trialEndsAt)) : null;
  const today = studioDate(input.now ?? new Date());
  const startDay = planStartDay(today, trialEnd);
  const period = monthOfDay(startDay);

  const { ownOverride, joining, offer } = await studioFirstPlanPrice(service, {
    tenantId: input.tenantId,
    today,
    trialEndsAt,
    joiningPrices: deps.joiningPrices,
  });
  const interval: PlanInterval = input.interval === "year" ? "year" : "month";
  const launchOverride = launchOfferOverrideAgorot(interval, joining);
  const override = ownOverride ?? launchOverride;
  const withSetup = setupCharged(interval, input.withSetup === true);
  // Full set-up covers every part, so parts are only charged without it.
  const helpParts = withSetup ? [] : parseHelpParts(input.helpParts ?? []);

  const { data: attempts, error: attemptsError } = await service
    .from("platform_payments")
    .select("attempt, status")
    .eq("tenant_id", input.tenantId)
    .eq("period_month", period);
  // Not known is not "not paid yet".
  if (attemptsError) throw attemptsError;
  const rows = (attempts ?? []) as Array<{ attempt: number; status: string }>;
  if (rows.some((r) => r.status === "succeeded")) return { ok: false, code: "already_paid" };
  const attempt = rows.reduce((max, r) => Math.max(max, Number(r.attempt) || 0), 0) + 1;

  // What it paid for its set-up call comes off, once (never off the ₪1 test amount).
  const { data: creditRows, error: creditError } = await service.rpc("setup_call_credit_for", { p_tenant_id: input.tenantId });
  if (creditError) throw creditError;
  const credit = ((creditRows ?? []) as Array<{ payment_id: string; amount_agorot: number }>)[0] ?? null;
  const setupCallAgorot = setupCallCreditAgorot(firstPaymentAgorot(interval, false, { overrideAgorot: override }), credit?.amount_agorot);

  const amountAgorot = firstPaymentAgorot(interval, withSetup, { overrideAgorot: override, helpParts, setupCallAgorot });
  const helpAgorot = helpPartsChargeAgorot(helpParts);
  const setupAgorot = amountAgorot - helpAgorot - firstPaymentAgorot(interval, false, { overrideAgorot: override, setupCallAgorot });

  const { data: inserted, error: insertError } = await service
    .from("platform_payments")
    .insert({
      tenant_id: input.tenantId,
      period_month: period,
      period_start: startDay,
      attempt,
      amount_agorot: amountAgorot,
      setup_agorot: setupAgorot,
      help_parts: helpParts,
      help_agorot: helpAgorot,
      billing_interval: interval,
      live_price: isLivePrice(amountAgorot),
      joining_price_agorot: launchOverride,
      private_offer: offer != null,
      setup_call_agorot: setupCallAgorot,
      setup_call_payment_id: setupCallAgorot > 0 ? credit?.payment_id : null,
      status: "pending",
    })
    .select("id")
    .single();
  if (insertError || !inserted?.id) throw insertError ?? new Error("platform payment not recorded");
  const paymentId = inserted.id as string;

  const { payer, language } = await loadStudioPayer(service, input.tenantId);
  const base = input.returnBaseUrl.replace(/\/+$/, "");
  try {
    const settings = await api.getDocumentSettings().catch(() => ({ DefaultDocumentType: undefined }));
    const documentType = Number(settings.DefaultDocumentType) > 0 ? Number(settings.DefaultDocumentType) : undefined;
    const page = await api.getPaymentPageRedirectUrl(buildPlatformCardOrder({
      paymentId,
      amountAgorot,
      setupAgorot,
      helpParts,
      helpAgorot,
      setupCallAgorot,
      interval,
      language,
      payer,
      documentType,
      ipnUrl: platformBillingIpnUrl(),
      successUrl: `${base}/admin/setup/payments?plan_card=done`,
      cancelUrl: `${base}/admin/setup/payments?plan_card=cancelled`,
    }));
    await service.from("platform_payments").update({ takbull_order_ref: page.uniqId, updated_at: new Date().toISOString() }).eq("id", paymentId);
    return { ok: true, url: takbullPaymentPageUrl(page.uniqId), paymentId, amountAgorot };
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 300) : "Takbull error";
    await service
      .from("platform_payments")
      .update({ status: "failed", error_message: message, updated_at: new Date().toISOString() })
      .eq("id", paymentId);
    return { ok: false, code: "takbull_error", message };
  }
}

export type PlatformIpnResult =
  | { status: "succeeded" | "failed"; paymentId: string; duplicate: boolean }
  | { status: "pending" | "amount_mismatch"; paymentId: string }
  /** One declined try on the "Pay" page: the studio can try again on the same page. */
  | { status: "declined_try"; paymentId: string }
  | { status: "unverified"; paymentId: string; reason: string }
  | { status: "unknown_order" };

/**
 * A saved-card charge (ChargeToken: Takbull's numeric order number) rather than a "Pay" page
 * (Takbull's uniqId). A declined saved-card charge ends that attempt; a declined try on a page
 * doesn't, because the studio can try again on the same page.
 */
export function isSavedCardCharge(row: { takbull_order_ref: string | null }): boolean {
  return !!row.takbull_order_ref && /^\d+$/.test(row.takbull_order_ref);
}

interface PlatformPaymentRow {
  id: string;
  tenant_id: string;
  period_month: string;
  period_start: string | null;
  billing_interval: PlanInterval | null;
  setup_agorot: number | null;
  help_parts?: string[] | null;
  amount_agorot: number;
  status: string;
  takbull_order_ref: string | null;
  takbull_transaction_id?: string | null;
  document_url?: string | null;
  error_code?: string | null;
  joining_price_agorot?: number | null;
  private_offer?: boolean | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadPlatformPayment(service: SupabaseClient, ipn: TakbullIpn): Promise<PlatformPaymentRow | null> {
  const cols = "id, tenant_id, period_month, period_start, billing_interval, setup_agorot, help_parts, amount_agorot, status, takbull_order_ref, takbull_transaction_id, document_url, error_code, joining_price_agorot, private_offer";
  const ref = ipn.orderReference?.startsWith(PLATFORM_ORDER_PREFIX) ? ipn.orderReference.slice(PLATFORM_ORDER_PREFIX.length) : null;
  if (ref && UUID.test(ref)) {
    const { data } = await service.from("platform_payments").select(cols).eq("id", ref).maybeSingle();
    if (data) return data as PlatformPaymentRow;
  }
  if (ipn.uniqId) {
    const { data } = await service.from("platform_payments").select(cols).eq("takbull_order_ref", ipn.uniqId).maybeSingle();
    if (data) return data as PlatformPaymentRow;
  }
  return null;
}

/**
 * The platform-billing-ipn handler. The notice only names the order: Takbull's own answers
 * (ValidateNotification + GetTransaction, with OpalSwift's keys) and our amount decide, as for
 * a studio's payments. On success the card is saved for the monthly charge and the next charge
 * is the first of the next month. Idempotent: a settled row changes nothing.
 */
export async function processPlatformBillingIpn(
  service: SupabaseClient,
  ipn: TakbullIpn,
  deps: {
    api?: TakbullApi;
    now?: () => Date;
    alert?: RefundAlert;
    /** After a plan payment is confirmed (once): set-up email to OpalSwift, set-up offer places. */
    onPaid?: (paid: { tenantId: string; paymentId: string; setupAgorot: number; helpParts: HelpPart[] }) => Promise<void>;
  } = {},
): Promise<PlatformIpnResult> {
  const row = await loadPlatformPayment(service, ipn);
  if (!row) return processCardCheckIpn(service, ipn, deps);
  // A saved-card charge is named by Takbull's order number, not the uniqId the notice carries.
  if (isSavedCardCharge(row)) return processSavedChargeIpn(service, ipn, row, deps);
  if (row.status === "succeeded") return { status: "succeeded", paymentId: row.id, duplicate: true };
  // A page payment marked failed by an earlier try can still be paid by a later try on the same
  // page (bug 26 Dec 2026: a card charged with nothing recorded). Other statuses are final.
  if (row.status !== "pending" && row.status !== "failed") {
    return { status: "failed", paymentId: row.id, duplicate: true };
  }

  const uniqId = row.takbull_order_ref ?? ipn.uniqId;
  if (!uniqId) return { status: "unverified", paymentId: row.id, reason: "no order" };
  if (ipn.uniqId && row.takbull_order_ref && ipn.uniqId !== row.takbull_order_ref) {
    return { status: "unverified", paymentId: row.id, reason: "order id mismatch" };
  }

  const api = deps.api ?? (await takbullApiForPlatform(service));
  const validation = await api.validateNotification(uniqId);
  const transaction = ipn.transactionInternalNumber ? await api.getTransaction(ipn.transactionInternalNumber) : null;
  // Platform charges are always in shekels (amount_agorot).
  const outcome = takbullOutcome({ expectedMinor: row.amount_agorot, expectedCurrency: "ILS", validation, transaction });
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  if (outcome === "unverified") {
    return { status: "unverified", paymentId: row.id, reason: validation.internalDescription ?? "not confirmed" };
  }
  if (outcome === "pending") return { status: "pending", paymentId: row.id };
  if (outcome === "amount_mismatch") {
    await service
      .from("platform_payments")
      .update({ error_code: "amount_mismatch", updated_at: nowIso })
      .eq("id", row.id);
    return { status: "amount_mismatch", paymentId: row.id };
  }
  if (outcome === "failed") {
    // Declined try on the "Pay" page: noted on the row, which stays as it is.
    console.log("platform billing: a try on the payment page was declined", row.id, ipn.transactionInternalNumber, ipn.statusCode);
    return { status: "declined_try", paymentId: row.id };
  }

  const tx = transaction as TakbullTransaction;
  const { data: upgraded, error } = await service
    .from("platform_payments")
    .update({
      status: "succeeded",
      takbull_transaction_id: ipn.transactionInternalNumber,
      document_url: tx.invoiceUniqId ?? null,
      error_code: null,
      error_message: null,
      updated_at: nowIso,
    })
    .eq("id", row.id)
    .in("status", ["pending", "failed"])
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!upgraded) return { status: "succeeded", paymentId: row.id, duplicate: true };

  if (tx.cardToken) {
    const { error: saveError } = await service.rpc("save_studio_card_token", {
      p_tenant_id: row.tenant_id,
      p_token: tx.cardToken,
      p_last4: tx.last4DigitsCardNumber ?? null,
      p_expiry: cardExpiry(tx),
      p_next_charge_on: nextPaymentDay(row.period_start ?? row.period_month, row.billing_interval ?? "month"),
      p_billing_interval: row.billing_interval ?? "month",
      p_setup_included: setupIncluded(row.billing_interval ?? "month", Number(row.setup_agorot) > 0),
    });
    if (saveError) throw saveError;
  }
  // A "Pay" page payment starts the plan: it keeps its launch offer or founder price until
  // joiningPriceEndsOn (3 months monthly, 12 months for a first year at once), or ends an earlier
  // one (the offer of the day the studio came back).
  const joiningAgorot = Number(row.joining_price_agorot) > 0 ? Number(row.joining_price_agorot) : null;
  const firstDay = row.period_start ?? row.period_month;
  // A monthly founder price ends with the owner's choice of the next price (platform-founder-price.ts),
  // never dearer than the step the founder was shown before paying, kept here.
  const founder = row.private_offer === true && (row.billing_interval ?? "month") === "month";
  let shown: { shown_step_agorot: number | null; shown_step_months: number | null } = { shown_step_agorot: null, shown_step_months: null };
  if (founder) {
    const { data: claim, error: claimError } = await service
      .from("platform_private_claims").select("code:platform_private_codes(step_agorot, step_months)").eq("tenant_id", row.tenant_id).maybeSingle();
    if (claimError) throw claimError;
    const code = (claim as { code: { step_agorot: number | null; step_months: number | null } | null } | null)?.code ?? null;
    const step = founderShownStep(code);
    shown = { shown_step_agorot: step.agorot, shown_step_months: step.months };
  }
  const joining = joiningAgorot
    ? {
      monthly_amount_agorot: joiningAgorot,
      joining_price_until: joiningPriceEndsOn(firstDay, row.billing_interval ?? "month"),
      founder_price_ask: founder,
      ...shown,
    }
    : { monthly_amount_agorot: null, joining_price_until: null, founder_price_ask: false };
  let update = service.from("studio_subscriptions").update({ ...joining, updated_at: nowIso }).eq("tenant_id", row.tenant_id);
  if (!joiningAgorot) update = update.not("joining_price_until", "is", null);
  const { error: joiningError } = await update;
  if (joiningError) throw joiningError;
  const helpParts = parseHelpParts(row.help_parts ?? []);
  if (helpParts.length) {
    const { error: partsError } = await service.rpc("add_studio_help_parts", { p_tenant_id: row.tenant_id, p_parts: helpParts });
    if (partsError) throw partsError;
  }
  const plan = row.billing_interval === "year" ? "OpalSwift yearly plan" : "OpalSwift monthly plan";
  await recordHqPayment(service, {
    studioTenantId: row.tenant_id,
    chargeType: "initial",
    amountAgorot: row.amount_agorot,
    description: Number(row.setup_agorot) > 0 ? `${plan} and set-up` : helpParts.length ? `${plan} and help with ${helpParts.length === 1 ? "one part" : `${helpParts.length} parts`}` : plan,
    providerRef: ipn.transactionInternalNumber as string,
    documentId: tx.invoiceUniqId ?? null,
    documentNumber: tx.documentNumber != null ? String(tx.documentNumber) : null,
    paidAt: nowIso,
  });
  await deps.onPaid?.({ tenantId: row.tenant_id, paymentId: row.id, setupAgorot: Number(row.setup_agorot) || 0, helpParts })
    .catch((e) => console.error("platform billing: after-payment step failed", row.id, e));
  return { status: "succeeded", paymentId: row.id, duplicate: false };
}

/**
 * The notice for a saved-card plan charge. ChargeToken answers with Takbull's order number; the
 * notice that follows (about a minute later, seen on live 27 Dec 2026) carries the order's uniqId
 * and transaction number. Before trusting it, Takbull's own GetOrder for that uniqId must name
 * this payment (as for a studio's renewals, takbullOrderIsOurs), then ValidateNotification and
 * GetTransaction with our amount decide, exactly as for a "Pay" page.
 *
 * Bug repeat-charge-notice-refused (27 Dec 2026): the notice was compared with the order number,
 * so it was always refused ("order id mismatch"). A charge left pending by an unclear answer then
 * stayed pending for good, and one already paid never got its transaction number (needed to
 * refund it in OpalSwift).
 * - Pending (unclear answer): settled here, the one shared way (settleSavedPlanCharge).
 * - Already paid: only its missing transaction number and receipt are filled in.
 * - Failed: final, as before.
 */
async function processSavedChargeIpn(
  service: SupabaseClient,
  ipn: TakbullIpn,
  row: PlatformPaymentRow,
  deps: { api?: TakbullApi; now?: () => Date },
): Promise<PlatformIpnResult> {
  if (row.status !== "pending" && row.status !== "succeeded") return { status: "failed", paymentId: row.id, duplicate: true };
  const paidAlready = row.status === "succeeded";
  if (paidAlready && row.takbull_transaction_id && row.document_url) {
    return { status: "succeeded", paymentId: row.id, duplicate: true };
  }
  const uniqId = ipn.uniqId;
  if (!uniqId) return { status: "unverified", paymentId: row.id, reason: "no order" };

  const api = deps.api ?? (await takbullApiForPlatform(service));
  const order = await api.getOrder(uniqId);
  if (!takbullOrderIsOurs(order, uniqId, `${PLATFORM_ORDER_PREFIX}${row.id}`)) {
    return { status: "unverified", paymentId: row.id, reason: "order is not this payment" };
  }
  const validation = await api.validateNotification(uniqId);
  const transaction = ipn.transactionInternalNumber ? await api.getTransaction(ipn.transactionInternalNumber) : null;
  const outcome = takbullOutcome({ expectedMinor: row.amount_agorot, expectedCurrency: "ILS", validation, transaction });
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  if (outcome === "unverified") {
    return { status: "unverified", paymentId: row.id, reason: validation.internalDescription ?? "not confirmed" };
  }
  if (outcome === "pending") return { status: "pending", paymentId: row.id };
  if (outcome === "amount_mismatch") {
    if (!paidAlready) {
      await service.from("platform_payments").update({ error_code: "amount_mismatch", updated_at: nowIso }).eq("id", row.id).eq("status", "pending");
    }
    return { status: "amount_mismatch", paymentId: row.id };
  }
  if (outcome === "failed") {
    if (paidAlready) {
      // Takbull's answer said completed, its transaction says otherwise: never changed by itself.
      console.error("platform billing: a paid saved-card charge has a declined transaction", row.id, ipn.transactionInternalNumber);
      return { status: "succeeded", paymentId: row.id, duplicate: true };
    }
    const { data: failedNow } = await service
      .from("platform_payments")
      .update({
        status: "failed",
        error_code: ipn.statusCode != null ? String(ipn.statusCode) : "declined",
        error_message: ipn.statusDescription?.slice(0, 300) ?? null,
        updated_at: nowIso,
      })
      .eq("id", row.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (failedNow) {
      // Counted like a decline on the charge itself: the next try follows the usual retry days.
      const { data: sub } = await service.from("studio_subscriptions").select("failed_attempts").eq("tenant_id", row.tenant_id).maybeSingle();
      await service
        .from("studio_subscriptions")
        .update({ failed_attempts: (Number((sub as { failed_attempts?: number } | null)?.failed_attempts) || 0) + 1, last_failed_at: nowIso, updated_at: nowIso })
        .eq("tenant_id", row.tenant_id);
    }
    return { status: "failed", paymentId: row.id, duplicate: !failedNow };
  }

  const tx = transaction as TakbullTransaction;
  const documentId = row.document_url ?? tx.invoiceUniqId ?? null;
  if (paidAlready) {
    const { error } = await service
      .from("platform_payments")
      .update({
        ...(row.takbull_transaction_id ? {} : { takbull_transaction_id: ipn.transactionInternalNumber }),
        ...(row.document_url || !documentId ? {} : { document_url: documentId }),
        updated_at: nowIso,
      })
      .eq("id", row.id)
      .eq("status", "succeeded");
    if (error) throw error;
    return { status: "succeeded", paymentId: row.id, duplicate: true };
  }

  const periodStart = row.period_start ?? row.period_month;
  const { data: sub } = await service
    .from("studio_subscriptions")
    .select(PLAN_AFTER_CHARGE_COLUMNS)
    .eq("tenant_id", row.tenant_id)
    .maybeSingle();
  const settled = await settleSavedPlanCharge(service, {
    paymentId: row.id,
    tenantId: row.tenant_id,
    periodStart,
    amountAgorot: row.amount_agorot,
    plan: planAfterCharge(
      (sub ?? { monthly_amount_agorot: null }) as Parameters<typeof planAfterCharge>[0],
      periodStart,
      row.billing_interval,
    ),
    orderRef: row.takbull_order_ref,
    documentId,
    documentNumber: tx.documentNumber != null ? String(tx.documentNumber) : null,
    transactionNumber: ipn.transactionInternalNumber ?? null,
    nowIso,
  });
  return { status: "succeeded", paymentId: row.id, duplicate: !settled };
}
