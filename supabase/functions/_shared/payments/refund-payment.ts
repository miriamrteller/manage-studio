import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { enqueueDocument } from "../enqueue-document.ts";
import {
  executeProviderRefund,
  ManualRefundRequiredError,
  RefundNotMadeError,
  refundDocumentIssuedWithRefund,
} from "./refund-provider.ts";
import { planRefund } from "./refund-amounts.ts";
import { isRequestKeyClash, requestKeyColumn } from "./record-request-key.ts";

/**
 * Gives a payment back, whole or in part: the provider's refund, the refund row, the audit line and
 * the credit document. The one way money goes back, used by the studio's Refund button
 * (process-refund), a client who cancels in time at a studio that gives the money back
 * (change-booking), and a payment that came after its time was let go (finalise-payment).
 */
export type RefundPaymentResult =
  | {
    ok: true;
    refundPaymentId: string;
    amountMinor: number;
    currency: string;
    /** Its credit document isn't made by OpalSwift because the credited document isn't known. */
    documentNotIssued?: "refund_original_unknown";
  }
  | { ok: false; error: "not_refundable" | "invalid_amount" | "already_recorded" }
  | { ok: false; error: "manual_required"; message: string; code: string; provider: string }
  /** The provider said no (or was never asked): no money moved. */
  | { ok: false; error: "refused"; message: string }
  | { ok: false; error: "provider" | "failed"; message: string };

/** The results where no money moved, so the refund may be pressed (or tried) again. */
export function refundMovedNoMoney(result: RefundPaymentResult): boolean {
  return !result.ok && ["not_refundable", "invalid_amount", "manual_required", "refused"].includes(result.error);
}

export const REFUNDABLE_PAYMENT_STATUSES = ["succeeded", "partially_refunded"] as const;

// deno-lint-ignore no-explicit-any
type PaymentRow = Record<string, any>;

export async function refundPayment(
  service: SupabaseClient,
  /** The whole payments row. */
  original: PaymentRow,
  input: {
    /** Left out: everything that has not been given back yet. */
    amountMinor?: number;
    reason: string | null;
    /** Record a refund already made outside the platform; no provider call. */
    manual?: boolean;
    /** Who pressed it; null when OpalSwift does it by itself. */
    actorUserId: string | null;
    /** The refund form's key: the same key again is the same refund (record-request-key.ts). */
    requestKey?: string;
  },
): Promise<RefundPaymentResult> {
  if (!(REFUNDABLE_PAYMENT_STATUSES as readonly string[]).includes(original.status as string)) {
    return { ok: false, error: "not_refundable" };
  }
  const plan = planRefund({
    totalMinor: original.total_amount_minor as number,
    alreadyRefundedMinor: original.refund_amount_minor as number | null,
    requestedMinor: input.amountMinor,
  });
  if (!plan.ok) return { ok: false, error: "invalid_amount" };
  const refundAmount = plan.amountMinor;
  const manualRefund = input.manual === true || original.provider === "manual";

  if (!manualRefund && original.provider_payment_ref) {
    try {
      await executeProviderRefund(
        service,
        {
          provider: original.provider as string,
          provider_payment_ref: original.provider_payment_ref as string,
        },
        refundAmount,
      );
    } catch (err) {
      if (err instanceof ManualRefundRequiredError) {
        return { ok: false, error: "manual_required", message: err.message, code: err.code, provider: err.provider };
      }
      if (err instanceof RefundNotMadeError) return { ok: false, error: "refused", message: err.message };
      return { ok: false, error: "provider", message: err instanceof Error ? err.message : "Provider refund failed" };
    }
  }

  const { error: savedErr } = await service
    .from("payments")
    .update({
      status: plan.newStatus,
      refund_amount_minor: plan.newRefundTotal,
      refunded_at: new Date().toISOString(),
      approved_by: input.actorUserId,
    })
    .eq("id", original.id);
  // The money has moved but isn't saved: unclear, so never tried again by itself (the claim stays).
  if (savedErr) return { ok: false, error: "failed", message: `Refund made but not saved: ${savedErr.message}` };

  const { data: refundRow, error: refundInsertError } = await service
    .from("payments")
    .insert({
      tenant_id: original.tenant_id,
      account_id: original.account_id,
      person_id: original.person_id,
      offering_id: original.offering_id,
      engagement_id: original.engagement_id,
      billing_account_id: original.billing_account_id,
      charge_type: "refund",
      provider: original.provider,
      provider_payment_ref: `refund_${original.id}_${Date.now()}`,
      payment_method: original.payment_method,
      pretax_amount_minor: 0,
      vat_rate: 0,
      vat_amount_minor: 0,
      total_amount_minor: -refundAmount,
      currency: original.currency,
      status: "succeeded",
      paid_at: new Date().toISOString(),
      refunds_payment_id: original.id,
      description: input.reason ?? "Refund",
      created_by: input.actorUserId,
      approved_by: input.actorUserId,
      ...requestKeyColumn(input.requestKey),
    })
    .select("id")
    .single();

  // Two presses at the same moment: the other one recorded this refund. Both set the payment's
  // refunded amount from the same starting point, so it is counted once.
  if (isRequestKeyClash(refundInsertError)) return { ok: false, error: "already_recorded" };
  if (refundInsertError || !refundRow) {
    return { ok: false, error: "failed", message: refundInsertError?.message ?? "Refund insert failed" };
  }

  await service.from("audit_log").insert({
    tenant_id: original.tenant_id,
    action: "payment.refunded",
    entity_type: "payment",
    entity_id: original.id as string,
    actor_id: input.actorUserId,
    after_state: {
      refund_payment_id: refundRow.id,
      amount_minor: refundAmount,
      manual: manualRefund,
      job_payment_request_id: original.job_payment_request_id ?? null,
      ...(input.actorUserId ? {} : { reason: input.reason }),
    },
  });

  // Photographer deposit/balance: a FULL refund releases the request from the
  // "all paid" gallery gate (refunded_manual); partial refunds keep it paid.
  if (original.job_payment_request_id && plan.releasesJobRequest) {
    await service
      .from("job_payment_requests")
      .update({
        status: "refunded_manual",
        refunded_at: new Date().toISOString(),
        refund_note: input.reason,
      })
      .eq("id", original.job_payment_request_id)
      .eq("payment_id", original.id)
      .eq("status", "paid");
  }

  // Takbull issues its own credit document with a refund made through it (RefundType 2 / 4):
  // queueing one here would make a second. A refund recorded by hand still gets queued.
  let documentNotIssued: "refund_original_unknown" | undefined;
  if (!refundDocumentIssuedWithRefund({ provider: original.provider as string, manual: manualRefund })) {
    const queued = await enqueueDocument(service, {
      tenantId: original.tenant_id as string,
      paymentId: refundRow.id as string,
      documentKind: "refund",
    });
    documentNotIssued = queued.reason;
  }

  return {
    ok: true,
    refundPaymentId: refundRow.id as string,
    amountMinor: refundAmount,
    currency: original.currency as string,
    ...(documentNotIssued ? { documentNotIssued } : {}),
  };
}
