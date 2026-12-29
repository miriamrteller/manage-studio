import { z } from "npm:zod@4.6.7";
import { handleOptions, jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { resolveOfferingPrice } from "../_shared/email-dist/pricing.js";
import { dueMonth, enrolmentFirstPayment, firstPaymentPeriod } from "../_shared/email-dist/classCharge.js";
import { MANUAL_PAYMENT_METHODS, payerReferenceFor } from "../_shared/email-dist/paymentMethods.js";
import { OWN_WAY_ID, recordedMethodName } from "../_shared/payments/own-way-name.ts";
import { finalisePayment } from "../_shared/payments/finalise-payment.ts";
import { recordManualRenewal } from "../_shared/payments/record-manual-renewal.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { sendNoDocumentPaymentConfirmation } from "../_shared/payments/send-payment-confirmation-email.ts";
import { paidAtFor } from "../_shared/payments/paid-on.ts";
import { recordStandalonePayment, StandalonePaymentSchema } from "../_shared/payments/record-standalone-payment.ts";
import { enqueueDocument } from "../_shared/enqueue-document.ts";
import { loadTermPrice, saveTermPlan, savedTermPrice } from "../_shared/payments/term-price.ts";
import { leftAfter, PERIOD_PATTERN, periodPaid } from "../_shared/payments/period-paid.ts";
import { studioDate } from "../_shared/email-dist/studioTime.js";
import { currencyOf } from "../_shared/email-dist/currency.js";
import { RECEIPT_EMAILS_SHAPE, receiptEmailColumns, rememberReceiptEmails } from "../_shared/payments/receipt-emails.ts";
import { alreadyRecorded, isRequestKeyClash, REQUEST_KEY_SHAPE, requestKeyColumn } from "../_shared/payments/record-request-key.ts";

const RecordPaymentBodySchema = z.object({
  engagement_id: z.string().guid(),
  method: z.enum(MANUAL_PAYMENT_METHODS),
  amount_minor: z.number().int().positive().optional(),
  note: z.string().max(500).optional(),
  /** PayPal only: the reference the studio typed (optional; kept on the payment). */
  reference: z.string().max(200).optional(),
  /** 'other' only: which of the studio's own ways it was paid by (its id; the name is read from the studio's ways). */
  own_way: z.string().regex(OWN_WAY_ID).optional(),
  /** Email the payer a "not a tax document" confirmation (invoicing "none" only). Default on. */
  send_confirmation: z.boolean().optional(),
  ...RECEIPT_EMAILS_SHAPE,
  ...REQUEST_KEY_SHAPE,
  /** YYYY-MM-DD the money was received; defaults to today. */
  paid_on: z.string().optional(),
  /**
   * The rest of a month paid in parts (YYYY-MM, or 'term' for the whole term up front):
   * from Owed to you, "Paid ₪100 of ₪190". Without it, the month that is due.
   */
  period: z.string().regex(PERIOD_PATTERN).optional(),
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

Deno.serve(withMonitoring("record-payment", async (req) => {
  const options = handleOptions(req);
  if (options) return options;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const auth = await requireAuthUser(req);
  if ("error" in auth) {
    return jsonResponse({ error: auth.error }, auth.status);
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid request body" }, 400);
  }
  // Linked to an enrolment / monthly plan / booking (engagement_id), or a standalone payment
  // from Finance -> Payments (who paid + what it's for).
  const linked = RecordPaymentBodySchema.safeParse(raw);
  const standalone = linked.success ? null : StandalonePaymentSchema.safeParse(raw);
  if (!linked.success && !standalone?.success) {
    return jsonResponse({ error: "Invalid request body" }, 400);
  }
  const paidOn = linked.success ? linked.data.paid_on : standalone?.success ? standalone.data.paid_on : undefined;
  const paid = paidAtFor(paidOn);
  if (!paid.ok) return jsonResponse({ error: paid.error }, 400);

  const service = createServiceClient();
  const { data: profile } = await service
    .from("user_profiles")
    .select("tenant_id, role")
    .eq("id", auth.user.id)
    .single();

  if (!profile?.tenant_id || !Array.isArray(profile.role) || !profile.role.includes("tenant_admin")) {
    return jsonResponse({ error: "tenant_admin role required" }, 403);
  }

  const tenantId = profile.tenant_id as string;

  // Save pressed again for the same payment (or a retry): the payment already recorded, never a
  // second one with a second receipt.
  const requestKey = linked.success ? linked.data.request_key : standalone?.success ? standalone.data.request_key : undefined;
  const earlier = await alreadyRecorded(service, tenantId, requestKey);
  if (earlier) return jsonResponse({ ok: true, paymentId: earlier, alreadyRecorded: true });
  const sameAsEarlier = async () =>
    jsonResponse({ ok: true, paymentId: await alreadyRecorded(service, tenantId, requestKey), alreadyRecorded: true });
  // One of the studio's own ways (Zelle …): its name, read from the studio's ways.
  const asked = linked.success ? linked.data : standalone?.success ? standalone.data : null;
  const methodName = asked ? await recordedMethodName(service, tenantId, asked.method, asked.own_way) : null;
  if (methodName === undefined) return jsonResponse({ error: "Unknown payment way" }, 400);

  if (!linked.success) {
    const input = standalone?.success ? standalone.data : null;
    if (!input) return jsonResponse({ error: "Invalid request body" }, 400);
    const result = await recordStandalonePayment(service, {
      tenantId,
      actorUserId: auth.user.id,
      body: input,
      paidAt: paid.paidAt,
      methodName,
    });
    if (!result.ok) return result.clash ? await sameAsEarlier() : jsonResponse({ error: result.error }, result.status);
    // Offline money still gets its receipt from the studio's invoicing service, where it can.
    await enqueueDocument(service, { tenantId, paymentId: result.paymentId, documentKind: "sale" });
    await rememberReceiptEmails(service, tenantId, input);
    await confirmToPayer(service, tenantId, result.paymentId, input.send_confirmation);
    return jsonResponse({ ok: true, paymentId: result.paymentId, personId: result.personId });
  }
  const body = linked.data;

  const { data: engagement, error: engagementError } = await service
    .from("engagements")
    .select("id, tenant_id, person_id, offering_id, billing_account_id, status, booked_starts_at, discount_minor, first_discount_minor, discount_lines, term_price, own_monthly_minor")
    .eq("id", body.engagement_id)
    .single();

  if (engagementError || !engagement || engagement.tenant_id !== tenantId) {
    return jsonResponse({ error: "Engagement not found" }, 404);
  }

  // The rest of an earlier month (or of the term) paid in parts: a part for that month only.
  if (body.period && engagement.status !== "pending_payment") {
    const soFar = await periodPaid(service, engagement.id as string, body.period);
    const { data: schedule } = await service
      .from("billing_schedules")
      .select("id, next_billing_date, status")
      .eq("engagement_id", engagement.id)
      .maybeSingle();
    const scheduleMonth = schedule?.next_billing_date ? dueMonth(schedule.next_billing_date as string) : null;
    // The month an active monthly plan is on is recorded the usual way below (it moves the plan
    // on). An enrolment waiting for a form (pending_waiver) or paused takes the part here.
    const planMonth = engagement.status === "active" && schedule && scheduleMonth === body.period;
    if (!planMonth && soFar.dueMinor !== null) {
      const stillDue = Math.max(0, soFar.dueMinor - soFar.paidMinor);
      if (stillDue <= 0 && body.amount_minor == null) {
        return jsonResponse({ error: "That month is already paid", code: "month_already_paid" }, 409);
      }
      const totalMinor = body.amount_minor ?? stillDue;
      const leftMinor = leftAfter(soFar.dueMinor, soFar.paidMinor, totalMinor);
      const [{ data: offering }, { data: tenant }, { data: person }] = await Promise.all([
        service.from("offerings").select("currency").eq("id", engagement.offering_id).single(),
        service.from("tenants").select("currency").eq("id", tenantId).single(),
        service.from("people").select("account_id").eq("id", engagement.person_id).single(),
      ]);
      const { data: partRow, error: partError } = await service
        .from("payments")
        .insert({
          tenant_id: tenantId,
          account_id: person?.account_id ?? null,
          person_id: engagement.person_id,
          offering_id: engagement.offering_id,
          engagement_id: engagement.id,
          billing_account_id: engagement.billing_account_id,
          charge_type: soFar.chargeType ?? "initial",
          provider: "manual",
          provider_payment_ref: `manual_part_${engagement.id}_${body.period}_${Date.now()}`,
          payment_method: body.method,
          payer_reference: payerReferenceFor(body.method, body.reference),
          payment_method_name: methodName,
          pretax_amount_minor: 0,
          vat_rate: 0,
          vat_amount_minor: 0,
          total_amount_minor: totalMinor,
          currency: currencyOf(offering?.currency, tenant?.currency),
          status: "succeeded",
          paid_at: paid.paidAt,
          description: body.note ?? `Rest of ${body.period === "term" ? "the term" : body.period}, ${body.method}`,
          paid_for_period: body.period,
          period_due_minor: soFar.dueMinor,
          created_by: auth.user.id,
          approved_by: auth.user.id,
          ...receiptEmailColumns(body),
          ...requestKeyColumn(body.request_key),
        })
        .select("id")
        .single();
      if (isRequestKeyClash(partError)) return await sameAsEarlier();
      if (partError || !partRow) return internalError("record-payment", partError ?? "Insert failed");
      await service.from("audit_log").insert({
        tenant_id: tenantId,
        action: "manual_payment_part_recorded",
        entity_type: "payment",
        entity_id: partRow.id,
        actor_id: auth.user.id,
        after_state: {
          engagement_id: engagement.id,
          period: body.period,
          method: body.method,
          amount_minor: totalMinor,
          due_minor: soFar.dueMinor,
          paid_before_minor: soFar.paidMinor,
          left_minor: leftMinor,
        },
      });
      await enqueueDocument(service, { tenantId, paymentId: partRow.id as string, documentKind: "sale" });
      await rememberReceiptEmails(service, tenantId, body);
      await confirmToPayer(service, tenantId, partRow.id as string, body.send_confirmation);
      return jsonResponse({ ok: true, paymentId: partRow.id, period: body.period, leftMinor });
    }
  }

  // An active enrolment on a monthly plan: record that month's fee paid at the studio.
  if (engagement.status === "active") {
    const result = await recordManualRenewal(service, {
      tenantId,
      engagement: {
        id: engagement.id as string,
        person_id: engagement.person_id as string,
        offering_id: engagement.offering_id as string,
        billing_account_id: engagement.billing_account_id as string | null,
      },
      method: body.method,
      reference: body.reference,
      methodName,
      amountMinor: body.amount_minor,
      note: body.note,
      paidAt: paid.paidAt,
      actorUserId: auth.user.id,
      receiptEmails: body,
      requestKey: body.request_key,
    }, {
      finalise: finalisePayment,
      priceMinor: (priceMinor) => resolveOfferingPrice({ price_minor: priceMinor }).totalMinor,
    });
    if (!result.ok) return result.code === "already_recorded" ? await sameAsEarlier() : jsonResponse({ error: result.error, code: result.code }, result.status);
    await rememberReceiptEmails(service, tenantId, body);
    await confirmToPayer(service, tenantId, result.paymentId, body.send_confirmation);
    return jsonResponse({ ok: true, paymentId: result.paymentId, period: result.period, leftMinor: result.leftMinor });
  }

  if (engagement.status !== "pending_payment") {
    return jsonResponse({ error: "Engagement is not pending payment" }, 409);
  }

  if (!engagement.billing_account_id) {
    return jsonResponse({ error: "Engagement missing billing account" }, 400);
  }

  const { data: existingPayment } = await service
    .from("payments")
    .select("id")
    .eq("engagement_id", body.engagement_id)
    .eq("status", "succeeded")
    .maybeSingle();

  if (existingPayment) {
    return jsonResponse({ error: "Payment already recorded" }, 409);
  }

  const [{ data: offering }, { data: tenant }] = await Promise.all([
    service.from("offerings").select("price_minor, currency, offering_type").eq("id", engagement.offering_id).single(),
    service.from("tenants").select("currency").eq("id", tenantId).single(),
  ]);

  if (!offering || !tenant) {
    return jsonResponse({ error: "Offering or tenant not found" }, 404);
  }

  // Term pricing: the amount the family was shown for their plan. When the family never opened
  // the payment page, the plan is worked out now: the up-front amount means the whole term,
  // anything else monthly payments.
  let term = await savedTermPrice(service, body.engagement_id);
  if (!term) {
    const loaded = await loadTermPrice(service, body.engagement_id);
    if (loaded) {
      const plan =
        body.amount_minor != null && body.amount_minor === loaded.price.firstPaymentMinor.upfront
          ? "upfront"
          : "monthly";
      term = await saveTermPlan(service, body.engagement_id, loaded, plan);
    }
  }
  const firstPayment = enrolmentFirstPayment({
    classPriceMinor: offering.price_minor as number,
    term,
    discountRow: engagement,
  });
  const pricing = resolveOfferingPrice({ price_minor: firstPayment.amountMinor });

  const totalMinor = body.amount_minor ?? pricing.totalMinor;
  // Paid in parts: the place goes ahead (nothing blocks), and what is left of the first month
  // (or of the term) stays owed until it is paid.
  // A booked appointment's rest is its booking balance (finalise-payment makes it), never a month
  // part too: one rule for what is left of a booking (bug: a deposit recorded by hand was owed
  // twice, once as a month and once as the booking balance).
  // (A project has its quote's deposit and balance, so it is left as before.)
  const { data: projectJob } = await service
    .from("job_details")
    .select("engagement_id")
    .eq("engagement_id", body.engagement_id)
    .maybeSingle();
  const isBooking = offering.offering_type === "appointment" && Boolean(engagement.booked_starts_at) && !projectJob;
  const period = isBooking ? null : firstPaymentPeriod({ term_price: term ?? engagement.term_price }, studioDate());
  const leftMinor = leftAfter(pricing.totalMinor, 0, totalMinor);

  const { data: person } = await service
    .from("people")
    .select("account_id")
    .eq("id", engagement.person_id)
    .single();

  const manualRef = `manual_${body.engagement_id}_${Date.now()}`;

  const { data: paymentRow, error: insertError } = await service
    .from("payments")
    .insert({
      tenant_id: tenantId,
      account_id: person?.account_id ?? null,
      person_id: engagement.person_id,
      offering_id: engagement.offering_id,
      engagement_id: body.engagement_id,
      billing_account_id: engagement.billing_account_id,
      charge_type: "initial",
      provider: "manual",
      provider_payment_ref: manualRef,
      payment_method: body.method,
      payer_reference: payerReferenceFor(body.method, body.reference),
      payment_method_name: methodName,
      pretax_amount_minor: 0,
      vat_rate: 0,
      vat_amount_minor: 0,
      total_amount_minor: totalMinor,
      currency: currencyOf(offering.currency, tenant.currency),
      status: "succeeded",
      paid_at: paid.paidAt,
      description: body.note ?? `Manual ${body.method} payment`,
      paid_for_period: period,
      period_due_minor: isBooking ? null : pricing.totalMinor,
      created_by: auth.user.id,
      approved_by: auth.user.id,
      ...receiptEmailColumns(body),
      ...requestKeyColumn(body.request_key),
    })
    .select("id, engagement_id, charge_type")
    .single();

  if (isRequestKeyClash(insertError)) return await sameAsEarlier();
  if (insertError || !paymentRow) {
    return internalError("record-payment", insertError ?? "Insert failed");
  }

  // Who recorded what amount, against the class price (the admin may enter a different one).
  await service.from("audit_log").insert({
    tenant_id: tenantId,
    action: "manual_payment_recorded",
    entity_type: "payment",
    entity_id: paymentRow.id,
    actor_id: auth.user.id,
    after_state: {
      engagement_id: body.engagement_id,
      method: body.method,
      amount_minor: totalMinor,
      class_price_minor: pricing.totalMinor,
      amount_changed: totalMinor !== pricing.totalMinor,
      period,
      left_minor: leftMinor,
    },
  });

  await finalisePayment(service, {
    tenantId,
    paymentRow: paymentRow as { id: string; engagement_id: string | null; charge_type: string },
    engagementId: body.engagement_id,
    chargeType: "initial",
    actorUserId: auth.user.id,
  });

  await rememberReceiptEmails(service, tenantId, body);
  await confirmToPayer(service, tenantId, paymentRow.id as string, body.send_confirmation);
  return jsonResponse({ ok: true, paymentId: paymentRow.id, period, leftMinor, ...(isBooking ? { booking: true } : {}) });
}));
