import { z } from "npm:zod@4.6.7";
import { MANUAL_PAYMENT_METHODS, payerReferenceFor } from "../_shared/email-dist/paymentMethods.js";
import { OWN_WAY_ID, recordedMethodName } from "../_shared/payments/own-way-name.ts";
import { handleOptions, jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { enqueueDocument } from "../_shared/enqueue-document.ts";
import { paidAtFor } from "../_shared/payments/paid-on.ts";
import { loadJobPaymentRequestById } from "../_shared/jobs/load-request.ts";
import { markJobPaymentRequestPaid } from "../_shared/jobs/mark-request-paid.ts";
import { canTransition } from "../_shared/email-dist/jobPaymentRequestState.js";
import { withMonitoring } from "../_shared/monitoring.ts";
import { sendNoDocumentPaymentConfirmation } from "../_shared/payments/send-payment-confirmation-email.ts";
import { notifyIfPhotoOrderPaid } from "../_shared/photo-shop/emails.ts";
import { notifyIfShopOrderPaid } from "../_shared/studio-shop/emails.ts";
import { isPartOfRequest } from "../_shared/email-dist/jobPaymentRequestState.js";
import { RECEIPT_EMAILS_SHAPE, receiptEmailColumns, rememberReceiptEmails } from "../_shared/payments/receipt-emails.ts";
import { alreadyRecorded, isRequestKeyClash, REQUEST_KEY_SHAPE, requestKeyColumn } from "../_shared/payments/record-request-key.ts";

/**
 * Admin "mark paid (cash / bank transfer)" for one job payment request.
 * Mirrors record-payment: human-approved (created_by/approved_by + audit_log),
 * one succeeded payments row, document queued for the tenant's invoicing
 * provider. Gross amounts (pretax/VAT 0) — the provider computes VAT.
 */
const BodySchema = z.object({
  request_id: z.string().guid(),
  method: z.enum(MANUAL_PAYMENT_METHODS),
  note: z.string().max(500).optional(),
  /** PayPal only: the reference the studio typed (optional; kept on the payment). */
  reference: z.string().max(200).optional(),
  /** 'other' only: which of the studio's own ways it was paid by (its id; the name is read from the studio's ways). */
  own_way: z.string().regex(OWN_WAY_ID).optional(),
  /** YYYY-MM-DD the money was received; defaults to today. */
  paid_on: z.string().optional(),
  /** What was actually paid (a discount, say); defaults to the request's amount. */
  amount_minor: z.number().int().positive().optional(),
  /** Email the payer a "not a tax document" confirmation (invoicing "none" only). Default on. */
  send_confirmation: z.boolean().optional(),
  ...RECEIPT_EMAILS_SHAPE,
  ...REQUEST_KEY_SHAPE,
});

/** A plain "not a tax document" confirmation for studios with no invoicing; never fails the request. */
async function confirmToPayer(service: Parameters<typeof sendNoDocumentPaymentConfirmation>[0], tenantId: string, paymentId: string, wanted: boolean | undefined) {
  if (wanted === false) return;
  try {
    await sendNoDocumentPaymentConfirmation(service, { tenantId, paymentId });
  } catch (err) {
    console.error("[confirmToPayer] failed", paymentId, err);
  }
}

Deno.serve(withMonitoring("record-job-payment", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const auth = await requireAuthUser(req);
  if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status);

  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await req.json());
  } catch {
    return jsonResponse({ error: "Invalid request body" }, 400);
  }

  const service = createServiceClient();
  const { data: profile } = await service
    .from("user_profiles")
    .select("tenant_id, role")
    .eq("id", auth.user.id)
    .single();
  const roles = (profile?.role as string[] | null) ?? [];
  if (!profile?.tenant_id || !(roles.includes("tenant_admin") || roles.includes("super_admin"))) {
    return jsonResponse({ error: "tenant_admin role required" }, 403);
  }
  const tenantId = profile.tenant_id as string;
  // One of the studio's own ways (Zelle …): its name, read from the studio's ways.
  const methodName = await recordedMethodName(service, tenantId, body.method, body.own_way);
  if (methodName === undefined) return jsonResponse({ error: "Unknown payment way" }, 400);

  // Save pressed again for the same payment (or a retry): the payment already recorded, never a
  // second one with a second receipt.
  const earlier = await alreadyRecorded(service, tenantId, body.request_key);
  if (earlier) return jsonResponse({ ok: true, paymentId: earlier, alreadyRecorded: true });

  const paid = paidAtFor(body.paid_on);
  if (!paid.ok) return jsonResponse({ error: paid.error }, 400);

  const request = await loadJobPaymentRequestById(service, body.request_id);
  if (!request || request.tenant_id !== tenantId) {
    return jsonResponse({ error: "Payment request not found" }, 404);
  }
  if (!canTransition(request.status, "mark_paid_manual")) {
    return jsonResponse({ error: `Request is ${request.status}` }, 409);
  }

  // Less than the request was paid (owner, 22 Dec 2026): in one transaction, the payment is
  // saved, the request is paid for what came in and the rest becomes a new payment due, so it
  // stays under Owed to you. Pressing Save twice changes nothing the second time.
  if (isPartOfRequest(body.amount_minor, request.amount_minor)) {
    const { data: part, error: partError } = await service.rpc("record_job_request_part", {
      p_request_id: request.id,
      p_amount_minor: body.amount_minor,
      p_method: body.method,
      p_paid_at: paid.paidAt,
      p_description: body.note ?? `${request.label} — manual ${body.method} (part)`,
      p_actor: auth.user.id,
    });
    if (partError) return internalError("record-job-payment", partError);
    const result = part as { ok: boolean; reason?: string; status?: string; payment_id?: string; rest_minor?: number; rest_request_id?: string };
    if (!result?.ok || !result.payment_id) {
      return jsonResponse({ error: result?.status ? `Request is ${result.status}` : (result?.reason ?? "Not recorded") }, 409);
    }
    await service.from("audit_log").insert({
      tenant_id: tenantId,
      action: "payment_succeeded",
      entity_type: "payment",
      entity_id: result.payment_id,
      actor_id: auth.user.id,
      after_state: {
        charge_type: "initial",
        engagement_id: request.engagement_id,
        job_payment_request_id: request.id,
        method: body.method,
        manual: true,
        amount_minor: body.amount_minor,
        request_amount_minor: request.amount_minor,
        amount_changed: true,
        rest_minor: result.rest_minor,
        rest_request_id: result.rest_request_id,
      },
    });
    // Who is emailed the receipt, on the payment before its receipt is asked for.
    const { error: emailsError } = await service
      .from("payments")
      .update({ ...receiptEmailColumns(body), payment_method_name: methodName })
      .eq("id", result.payment_id)
      .eq("tenant_id", tenantId);
    if (emailsError) return internalError("record-job-payment", emailsError);
    // The order follows its request as with a full payment; tell the studio what to hand over.
    await notifyIfPhotoOrderPaid(service, request.id);
    await notifyIfShopOrderPaid(service, request.id);
    await enqueueDocument(service, { tenantId, paymentId: result.payment_id, documentKind: "sale" });
    await rememberReceiptEmails(service, tenantId, body);
    await confirmToPayer(service, tenantId, result.payment_id, body.send_confirmation);
    return jsonResponse({ ok: true, paymentId: result.payment_id, leftMinor: result.rest_minor });
  }

  const { data: engagement } = await service
    .from("engagements")
    .select("id, person_id, offering_id, billing_account_id")
    .eq("id", request.engagement_id)
    .eq("tenant_id", tenantId)
    .single();
  if (!engagement) return jsonResponse({ error: "Job not found" }, 404);

  const { data: person } = await service
    .from("people")
    .select("account_id")
    .eq("id", engagement.person_id)
    .single();

  const { data: paymentRow, error: insertError } = await service
    .from("payments")
    .insert({
      tenant_id: tenantId,
      account_id: person?.account_id ?? null,
      person_id: engagement.person_id,
      offering_id: engagement.offering_id,
      engagement_id: request.engagement_id,
      billing_account_id: engagement.billing_account_id,
      job_payment_request_id: request.id,
      charge_type: "initial",
      provider: "manual",
      provider_payment_ref: `manual_jpr_${request.id}_${Date.now()}`,
      payment_method: body.method,
      payer_reference: payerReferenceFor(body.method, body.reference),
      payment_method_name: methodName,
      pretax_amount_minor: 0,
      vat_rate: 0,
      vat_amount_minor: 0,
      total_amount_minor: body.amount_minor ?? request.amount_minor,
      currency: request.currency.toUpperCase(),
      status: "succeeded",
      paid_at: paid.paidAt,
      description: body.note ?? `${request.label} — manual ${body.method}`,
      created_by: auth.user.id,
      approved_by: auth.user.id,
      ...receiptEmailColumns(body),
      ...requestKeyColumn(body.request_key),
    })
    .select("id")
    .single();
  if (isRequestKeyClash(insertError)) {
    return jsonResponse({ ok: true, paymentId: await alreadyRecorded(service, tenantId, body.request_key), alreadyRecorded: true });
  }
  if (insertError || !paymentRow) {
    return internalError("record-job-payment", insertError ?? "Insert failed");
  }

  const marked = await markJobPaymentRequestPaid(service, {
    requestId: request.id,
    paymentId: paymentRow.id as string,
    actorUserId: auth.user.id,
    method: body.method,
  });

  if (marked.outcome !== "paid") {
    // Lost a race (e.g. the client's card payment landed meanwhile): keep the
    // ledger honest — the manual row records money the studio says it received —
    // but tell the admin so they can refund one of the two.
    return jsonResponse(
      { error: `Request could not be marked paid (${marked.outcome})`, paymentId: paymentRow.id },
      409,
    );
  }

  await service.from("audit_log").insert({
    tenant_id: tenantId,
    action: "payment_succeeded",
    entity_type: "payment",
    entity_id: paymentRow.id,
    actor_id: auth.user.id,
    after_state: {
      charge_type: "initial",
      engagement_id: request.engagement_id,
      job_payment_request_id: request.id,
      method: body.method,
      manual: true,
      amount_minor: body.amount_minor ?? request.amount_minor,
      request_amount_minor: request.amount_minor,
      amount_changed: body.amount_minor !== undefined && body.amount_minor !== request.amount_minor,
    },
  });

  // Offline money still needs a receipt from the tenant's invoicing provider.
  await enqueueDocument(service, { tenantId, paymentId: paymentRow.id as string, documentKind: "sale" });
  await rememberReceiptEmails(service, tenantId, body);
  await confirmToPayer(service, tenantId, paymentRow.id as string, body.send_confirmation);

  return jsonResponse({ ok: true, paymentId: paymentRow.id });
}));
