import type { Language } from "../../email-dist/i18n/languages.js";
import { receiptAddressLine } from "../../email-dist/clientReceiptDetails.js";
import { RECEIPT_LANGUAGE_COLUMNS, receiptLanguage } from "../../email-dist/receiptLanguage.js";
import { ManualRefundRequiredError } from "../refund-errors.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { getYpayAccessToken, ypayPost, ypayVerifyAccessToken, YpayApiError } from "../ypay/client.ts";
import { getYpayCredentials } from "../ypay/credentials.ts";
import { resolveYpayCustomer } from "../ypay/customer.ts";
import {
  insertPendingYpayPayment,
  loadYpayPaymentByRef,
} from "../ypay/pending-charge.ts";
import { parseYpayCallback, peekYpayChargeIdentifier } from "../ypay/callback.ts";
import { isYpayContactError } from "../ypay/errors.ts";
import { verifyYpayTransaction } from "../ypay/verify-callback.ts";
import { ypayDocTypeFor } from "../ypay/document.ts";
import type { ChargeParams, ChargeResult, PaymentEvent, PaymentProvider } from "../types.ts";
import { minorToMajor } from "../../email-dist/money.js";

/**
 * YPay payment adapter — live (API v1.9).
 *
 * Hosted flow: POST /payment returns a UPAY-backed redirect URL; the outcome arrives
 * asynchronously on notifyUrl. A pending payment row is inserted before the redirect
 * (D5). The tax document is issued by YPay bundled with the charge: docType 109
 * (invoice-receipt) by default, or 108 (receipt) when the studio chose that in
 * Settings (tenants.ypay_document_type) — see ypay/document.ts. Offline cash / bank money is
 * documented standalone by invoicing/providers/ypay.ts.
 *
 * NOT SUPPORTED by the YPay API: saved-card tokenization and refunds. chargeWithToken
 * and refundCharge therefore throw. This means a YPay tenant cannot run unattended
 * monthly token renewals — YPay covers one-time and installment payments only.
 */

function resolveNotifyUrl(): string {
  const env = (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env;
  const explicit = env?.get("YPAY_NOTIFY_URL")?.trim();
  if (explicit) return explicit;

  const supabaseUrl = env?.get("SUPABASE_URL")?.trim();
  if (!supabaseUrl) {
    throw new Error("YPAY_NOTIFY_URL is not set and SUPABASE_URL is unavailable to derive it");
  }
  return `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/handle-payment-event`;
}

function resolveAppUrl(path: string): string {
  const env = (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env;
  const appUrl = env?.get("APP_URL")?.trim();
  if (!appUrl) throw new Error("APP_URL is not set — required for YPay success/failure URLs");
  return `${appUrl.replace(/\/+$/, "")}${path}`;
}

/** tenants.ypay_document_type (108 receipt / 109 invoice-receipt); null when unreadable → 109. */
async function loadTenantReceipt(service: SupabaseClient, tenantId: string, clientLanguage: string | null): Promise<{ documentType: number | null; language: Language }> {
  const { data } = await service.from("tenants").select(`ypay_document_type, ${RECEIPT_LANGUAGE_COLUMNS}`).eq("id", tenantId).maybeSingle();
  const row = data as { ypay_document_type?: number | string | null; country?: string | null; receipt_language?: string | null } | null;
  return { documentType: row?.ypay_document_type == null ? null : Number(row.ypay_document_type), language: receiptLanguage(row, { receipt_language: clientLanguage }) };
}

export class YpayPaymentProvider implements PaymentProvider {
  readonly slug = "ypay";

  constructor(private readonly service: SupabaseClient) {}

  async createCharge(params: ChargeParams): Promise<ChargeResult> {
    if (params.savedToken) {
      throw new YpayApiError(
        "YPay does not support saved-token charges — its API has no tokenization (see providers/ypay.ts).",
      );
    }

    const { metadata } = params;
    const credentials = await getYpayCredentials(this.service, metadata.tenant_id);
    const token = await getYpayAccessToken(this.service, metadata.tenant_id, credentials);
    const customer = await resolveYpayCustomer(this.service, metadata.billing_account_id);
    const tenant = await loadTenantReceipt(this.service, metadata.tenant_id, customer.receiptLanguage);
    const docType = ypayDocTypeFor(tenant.documentType);
    const address = receiptAddressLine(customer, tenant.language);

    // chargeIdentifier must be unique per charge (YPay error 4001 otherwise).
    const chargeIdentifier = crypto.randomUUID();

    await insertPendingYpayPayment(this.service, {
      chargeIdentifier,
      amountMinor: params.amountMinor,
      currency: params.currency,
      metadata,
      // The document asked for now: a status change before YPay's callback never relabels it.
      saleDocumentKind: docType === 108 ? "receipt" : "tax_invoice_receipt",
    });

    const totalMajor = minorToMajor(params.amountMinor);
    const contact = { email: customer.email, name: customer.name, ...(customer.phone ? { mobile: customer.phone } : {}) };
    const onReceipt = {
      ...(customer.businessId ? { businessID: customer.businessId } : {}),
      ...(address ? { address } : {}),
    };
    const charge = {
      chargeIdentifier,
      payments: params.installments && params.installments > 1 ? params.installments : 1,
      docType,
      // YPay emails the client their receipt, unless the studio ticked no receipts for them
      // (YPay's docs: false sends no email). The address itself stays: YPay requires one.
      mail: !customer.noReceipts,
      signDoc: true,
      lang: tenant.language,
      currency: params.currency.toUpperCase(),
      items: [
        {
          price: totalMajor,
          quantity: 1,
          vatIncluded: true,
          name: params.lineItem.name,
          description: params.lineItem.description ?? params.lineItem.name,
        },
      ],
      notifyUrl: resolveNotifyUrl(),
      successUrl: params.returnUrls?.success ?? resolveAppUrl("/enrol/complete"),
      failureUrl: params.returnUrls?.failure ?? resolveAppUrl("/enrol/failed"),
    };
    // Nothing may block a payment: when YPay says no to the client's details, it is asked once more,
    // for the same charge, without what is only for the receipt.
    const payload = await ypayPost("payment", token, { ...charge, contact: { ...contact, ...onReceipt } }).catch((err: unknown) => {
      if (Object.keys(onReceipt).length === 0 || !isYpayContactError(err)) throw err;
      console.error(`[ypay] the client's receipt details were refused (${(err as YpayApiError).code}), the payment goes on without them`);
      return ypayPost("payment", token, { ...charge, contact });
    });

    const redirectUrl = payload.url;
    if (typeof redirectUrl !== "string" || redirectUrl === "") {
      throw new YpayApiError("YPay /payment returned no redirect URL");
    }

    return {
      providerPaymentRef: chargeIdentifier,
      pageUrl: redirectUrl,
      pendingWebhook: true,
    };
  }

  /**
   * Parse AND verify a hosted callback. YPay signs nothing, so a success claim is
   * confirmed against getTransactionsInfo before it settles; failure raises and the
   * payment stays pending.
   */
  async constructEvent(rawBody: string, _headers: Headers, tenantId: string): Promise<PaymentEvent> {
    const chargeIdentifier = peekYpayChargeIdentifier(rawBody);
    if (!chargeIdentifier) {
      throw new Error("YPay callback missing chargeIdentifier");
    }

    const pending = await loadYpayPaymentByRef(this.service, chargeIdentifier);
    if (!pending) {
      throw new Error(`YPay callback references unknown charge ${chargeIdentifier}`);
    }
    if (pending.tenant_id !== tenantId) {
      throw new Error(`YPay callback tenant mismatch for charge ${chargeIdentifier}`);
    }

    const parsed = parseYpayCallback(rawBody, chargeIdentifier, {
      tenant_id: pending.tenant_id,
      engagement_id: pending.engagement_id ?? "",
      billing_account_id: pending.billing_account_id ?? "",
      charge_type: (pending.charge_type as "initial" | "renewal") ?? "initial",
    });

    if (parsed.event.type !== "payment.succeeded") {
      return parsed.event;
    }

    const outcome = await verifyYpayTransaction({
      service: this.service,
      tenantId: pending.tenant_id,
      transactionId: parsed.transactionId as string,
      expectedAmountMinor: parsed.event.amountMinor,
    });

    if (!outcome.verified) {
      throw new Error(
        `YPay success callback for charge ${chargeIdentifier} could not be verified: ${outcome.reason}`,
      );
    }

    return parsed.event;
  }

  async chargeWithToken(_params: ChargeParams): Promise<ChargeResult> {
    throw new YpayApiError(
      "YPay has no tokenization — unattended token renewals are not supported (see providers/ypay.ts).",
    );
  }

  async refundCharge(_params: {
    providerPaymentRef: string;
    amountMinor: number;
  }): Promise<{ providerRefundRef: string }> {
    throw new ManualRefundRequiredError(
      "ypay",
      "YPay refunds are not exposed by the API — refund in the YPay dashboard, then record the refund here.",
    );
  }

  async verifyCredentials(tenantId: string): Promise<{ valid: boolean; message: string }> {
    try {
      const credentials = await getYpayCredentials(this.service, tenantId);
      await ypayVerifyAccessToken(credentials);
      return { valid: true, message: "YPay credentials accepted." };
    } catch (error) {
      return { valid: false, message: error instanceof Error ? error.message : String(error) };
    }
  }
}
