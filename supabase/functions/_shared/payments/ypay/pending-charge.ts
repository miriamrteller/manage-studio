import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { auditPaymentPendingCreated } from "../payment-audit.ts";
import type { ChargeMetadata } from "../types.ts";

/**
 * Insert a pending payment row before the hosted redirect (D5).
 * `provider_payment_ref` = our chargeIdentifier until the callback upgrades it to
 * YPay's transactionId. Kept YPay-local so providers stay decoupled.
 */
export async function insertPendingYpayPayment(
  service: SupabaseClient,
  params: {
    chargeIdentifier: string;
    amountMinor: number;
    currency: string;
    metadata: ChargeMetadata;
    /** The document YPay is asked to issue with this charge. */
    saleDocumentKind?: "receipt" | "tax_invoice_receipt" | null;
  },
): Promise<{ paymentId: string }> {
  const { metadata, chargeIdentifier, amountMinor, currency } = params;

  const { data: engagement, error: engError } = await service
    .from("engagements")
    .select("id, person_id, offering_id, billing_account_id")
    .eq("id", metadata.engagement_id)
    .single();

  if (engError || !engagement) {
    throw new Error(`Engagement not found for pending YPay payment: ${metadata.engagement_id}`);
  }

  const { data: person, error: personError } = await service
    .from("people")
    .select("account_id")
    .eq("id", engagement.person_id)
    .eq("tenant_id", metadata.tenant_id)
    .maybeSingle();
  // Like the enrolment read above: a payment saved without its family would be a wrong money record.
  if (personError) throw new Error(`Person could not be read for pending YPay payment: ${personError.message}`);

  const pretax = Number(metadata.pretax_amount_minor ?? 0);
  const vat = Number(metadata.vat_amount_minor ?? 0);
  const vatRate = Number(metadata.vat_rate ?? 0);

  const { data: inserted, error: insertError } = await service
    .from("payments")
    .insert({
      tenant_id: metadata.tenant_id,
      account_id: person?.account_id ?? null,
      person_id: metadata.person_id ?? engagement.person_id,
      offering_id: metadata.offering_id ?? engagement.offering_id,
      engagement_id: metadata.engagement_id,
      billing_account_id: metadata.billing_account_id,
      charge_type: metadata.charge_type,
      provider: "ypay",
      provider_payment_ref: chargeIdentifier,
      payment_method: "card",
      pretax_amount_minor: pretax,
      vat_rate: vatRate,
      vat_amount_minor: vat,
      total_amount_minor: amountMinor,
      currency: currency.toUpperCase(),
      status: "pending",
      description: `${metadata.charge_type} payment ${metadata.engagement_id} (pending YPay chargeIdentifier=${chargeIdentifier})`,
      sale_document_kind: params.saleDocumentKind ?? null,
    })
    .select("id")
    .single();

  if (insertError || !inserted) {
    throw insertError ?? new Error("Pending YPay payment insert failed");
  }

  const paymentId = inserted.id as string;
  await auditPaymentPendingCreated(service, {
    tenantId: metadata.tenant_id,
    paymentId,
    providerPaymentRef: chargeIdentifier,
    engagementId: metadata.engagement_id,
    chargeType: metadata.charge_type,
    provider: "ypay",
    amountMinor,
    currency: currency.toUpperCase(),
  });

  return { paymentId };
}

export interface YpayPendingPaymentRow {
  id: string;
  tenant_id: string;
  engagement_id: string | null;
  charge_type: string;
  status: string;
  total_amount_minor: number;
  billing_account_id: string | null;
  person_id: string | null;
  offering_id: string | null;
  pretax_amount_minor: number;
  vat_amount_minor: number;
  vat_rate: number;
  currency: string;
  /** Set when the charge was created for a photographer deposit/balance request. */
  job_payment_request_id: string | null;
  /** The document asked for with this charge, fixed when it was made. */
  sale_document_kind?: string | null;
}

/** Load a payment by provider_payment_ref (chargeIdentifier or transactionId). */
export async function loadYpayPaymentByRef(
  service: SupabaseClient,
  providerPaymentRef: string,
): Promise<YpayPendingPaymentRow | null> {
  const { data, error } = await service
    .from("payments")
    .select(
      "id, tenant_id, engagement_id, charge_type, status, total_amount_minor, billing_account_id, person_id, offering_id, pretax_amount_minor, vat_amount_minor, vat_rate, currency, job_payment_request_id, sale_document_kind",
    )
    .eq("provider_payment_ref", providerPaymentRef)
    .maybeSingle();

  if (error) throw error;
  return (data ?? null) as YpayPendingPaymentRow | null;
}
