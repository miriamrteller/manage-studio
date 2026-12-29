import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { monthAfter, savedTermPrice, termAmountNote } from "./term-price.ts";
import { loadEngagementDiscount } from "./class-discount.ts";
import { termMonthlyPayment } from "../email-dist/classCharge.js";
import { enqueueDocument } from "../enqueue-document.ts";
import { engagementHasSignedWaiver } from "../engagement-waiver.ts";
import { resolveAdminLinkRecipientEmail } from "../enrolment-recipient.ts";
import { buildEnrolmentConfirmationPayload } from "../build-enrolment-confirmation-payload.ts";
import { sendAppointmentConfirmationEmails } from "../send-appointment-confirmation-emails.ts";
import {
  resolveTenantSender,
  TENANT_SENDER_COLUMNS,
  type TenantSender,
  type TenantSenderInput,
} from "../notification-from.ts";
import { sendRenderedEmail, EMAIL_TEMPLATE_NAMES } from "../email-send.ts";
import { signWaiverToken } from "../waiver-token.ts";
import { advanceBillingSchedule } from "./advance-billing-schedule.ts";
import { syncBookingEventInsert } from "../sync-booking-event.ts";
import { ensureBookingBalance, recordBookingBalanceFailure } from "./booking-balance.ts";
import { tenantBaseUrlFor } from "../tenant-url.ts";
import { clientSignInUrlFor } from "../client-login.ts";
import type { FinalisePaymentParams } from "./types.ts";
import { mustRead } from "../edge-runtime/must-read.ts";
import { reportEdgeError } from "../monitoring.ts";
import { UNPAID_RELEASED } from "../email-dist/bookingChange.js";
import { returnLatePayment } from "../booking-late-payment.ts";

async function auditExists(
  service: SupabaseClient,
  tenantId: string,
  action: string,
  entityId: string,
): Promise<boolean> {
  const { data } = await service
    .from("audit_log")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("action", action)
    .eq("entity_id", entityId)
    .limit(1)
    .maybeSingle();
  return Boolean(data);
}

async function sendConfirmationEmail(
  service: SupabaseClient,
  params: {
    tenantId: string;
    paymentId: string;
    engagementId: string;
    engagementStatus: string;
    waiverDeadline: string | null;
  },
): Promise<void> {
  const { data: engagementBrief } = await service
    .from("engagements")
    .select("booked_starts_at")
    .eq("id", params.engagementId)
    .maybeSingle();

  if (engagementBrief?.booked_starts_at) {
    await sendAppointmentConfirmationEmails(service, params);
    return;
  }

  if (await auditExists(service, params.tenantId, "payment_confirmation_email_sent", params.paymentId)) {
    return;
  }

  const pendingWaiver = params.engagementStatus === "pending_waiver";
  let signUrl: string | undefined;

  if (pendingWaiver) {
    const payloadPreview = await buildEnrolmentConfirmationPayload(service, {
      tenantId: params.tenantId,
      paymentId: params.paymentId,
      engagementId: params.engagementId,
      pendingWaiver: true,
      deadlineDate: params.waiverDeadline ?? undefined,
    });

    if (!payloadPreview?.recipientEmail) {
      await service.from("audit_log").insert({
        tenant_id: params.tenantId,
        action: "payment_confirmation_email_skipped",
        entity_type: "payment",
        entity_id: params.paymentId,
        after_state: {
          reason: "no_recipient",
          engagement_id: params.engagementId,
        },
      });
      return;
    }

    const expireAt = params.waiverDeadline
      ? Math.floor(new Date(params.waiverDeadline).getTime() / 1000)
      : Math.floor(Date.now() / 1000) + 7 * 24 * 3600;
    const wt = await signWaiverToken(service, {
      eid: params.engagementId,
      tid: params.tenantId,
      em: payloadPreview.recipientEmail,
      exp: expireAt,
    });
    // Tenant-specific link: derived from tenants.subdomain, not the platform APP_URL.
    const tenantBase = await tenantBaseUrlFor(service, params.tenantId);
    signUrl = `${tenantBase}/enrol/complete?engagementId=${encodeURIComponent(params.engagementId)}&wt=${wt}`;
  }

  const payload = await buildEnrolmentConfirmationPayload(service, {
    tenantId: params.tenantId,
    paymentId: params.paymentId,
    engagementId: params.engagementId,
    pendingWaiver,
    signUrl,
    deadlineDate: params.waiverDeadline ?? undefined,
  });

  if (!payload) {
    const fallbackEmail = await resolveAdminLinkRecipientEmail(
      service,
      params.tenantId,
      params.engagementId,
    );
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: "payment_confirmation_email_skipped",
      entity_type: "payment",
      entity_id: params.paymentId,
      after_state: {
        reason: fallbackEmail ? "missing_payment_or_tenant" : "no_recipient",
        engagement_id: params.engagementId,
      },
    });
    return;
  }

  const { data: tenantRow } = await service
    .from("tenants")
    .select(`primary_color, accent_color, skin, health_declaration, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", params.tenantId)
    .single();

  if (!tenantRow) {
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: "payment_confirmation_email_skipped",
      entity_type: "payment",
      entity_id: params.paymentId,
      after_state: {
        reason: "missing_tenant",
        engagement_id: params.engagementId,
      },
    });
    return;
  }

  let sender: TenantSender;
  try {
    sender = resolveTenantSender(tenantRow as unknown as TenantSenderInput);
  } catch (error) {
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: "payment_confirmation_email_skipped",
      entity_type: "payment",
      entity_id: params.paymentId,
      after_state: {
        reason: "sender_not_configured",
        message: error instanceof Error ? error.message : String(error),
        engagement_id: params.engagementId,
      },
    });
    return;
  }

  // Every booked client has a login: the email signs them straight in (3 days).
  // Any failure: the email goes without the button.
  const signInUrl = await (async () =>
    clientSignInUrlFor(service, {
      tenantId: params.tenantId,
      email: payload.recipientEmail,
      engagementId: params.engagementId,
      tenantBase: await tenantBaseUrlFor(service, params.tenantId),
    }))().catch(() => null);
  if (signInUrl) payload.variables.signInUrl = signInUrl;

  try {
    await sendRenderedEmail({
      to: payload.recipientEmail,
      from: sender.from,
      replyTo: sender.replyTo,
      renderInput: {
        templateName: EMAIL_TEMPLATE_NAMES.ENROLMENT_CONFIRMATION,
        language: payload.language,
        vertical: (tenantRow as { skin?: string | null }).skin ?? null,
        healthDeclarations: (tenantRow as { health_declaration?: boolean | null }).health_declaration ?? null,
        schoolName: payload.schoolName,
        tenantColors: {
          primary_color: tenantRow.primary_color,
          accent_color: tenantRow.accent_color,
        },
        variables: payload.variables,
      },
    });

    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: "payment_confirmation_email_sent",
      entity_type: "payment",
      entity_id: params.paymentId,
      after_state: {
        engagement_id: params.engagementId,
        recipient_email: payload.recipientEmail,
      },
    });
  } catch (err) {
    console.error("[finalisePayment] confirmation email failed:", err);
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: "payment_confirmation_email_failed",
      entity_type: "payment",
      entity_id: params.paymentId,
      after_state: {
        engagement_id: params.engagementId,
        recipient_email: payload.recipientEmail,
        message: err instanceof Error ? err.message : String(err),
      },
    });
  }
}

/** What happened to a booking or enrolment whose first payment (or free confirmation) came in. */
export interface ActivatedEngagement {
  status: string;
  waiverDeadline: string | null;
  skipped: boolean;
  /** A paid booking whose time is no longer free: the money should go back. */
  timeGone?: boolean;
}

export async function activateInitialEngagement(
  service: SupabaseClient,
  tenantId: string,
  engagementId: string,
): Promise<ActivatedEngagement> {
  const { data: engagement } = await service
    .from("engagements")
    .select("status, payment_received_at, offering_id, booked_starts_at, booked_ends_at, cancellation_reason")
    .eq("id", engagementId)
    .single();

  if (
    engagement?.status === "active" ||
    (engagement?.status === "pending_waiver" && engagement.payment_received_at)
  ) {
    return { status: engagement.status as string, waiverDeadline: null, skipped: false };
  }

  // The package lets an unpaid time go, and the client's payment came just after: the booking
  // comes back when its time is still free (and still ahead). Otherwise the money goes back.
  const letGo = engagement?.status === "cancelled" && engagement.cancellation_reason === UNPAID_RELEASED;

  // Late payment after hold expiry (or withdraw) must not revive the booking.
  if ((engagement?.status === "cancelled" && !letGo) || engagement?.status === "withdrawn") {
    if (!(await auditExists(service, tenantId, "payment_activation_skipped", engagementId))) {
      await service.from("audit_log").insert({
        tenant_id: tenantId,
        action: "payment_activation_skipped",
        entity_type: "engagement",
        entity_id: engagementId,
        after_state: {
          reason: "terminal_status",
          status: engagement.status,
        },
      });
    }
    return { status: engagement.status as string, waiverDeadline: null, skipped: true };
  }

  if (engagement?.status !== "pending_payment" && !letGo) {
    if (!(await auditExists(service, tenantId, "payment_activation_skipped", engagementId))) {
      await service.from("audit_log").insert({
        tenant_id: tenantId,
        action: "payment_activation_skipped",
        entity_type: "engagement",
        entity_id: engagementId,
        after_state: {
          reason: "unexpected_status",
          status: engagement?.status ?? null,
        },
      });
    }
    return {
      status: (engagement?.status as string) ?? "unknown",
      waiverDeadline: null,
      skipped: true,
    };
  }

  // Appointment: refuse activation if another booking already owns the slot.
  if (engagement?.booked_starts_at && engagement.booked_ends_at) {
    const { data: conflicts } = await service
      .from("engagements")
      .select("id")
      .eq("tenant_id", tenantId)
      .neq("id", engagementId)
      .not("booked_starts_at", "is", null)
      .in("status", ["pending_payment", "active", "pending_waiver"])
      .lt("booked_starts_at", engagement.booked_ends_at)
      .gt("booked_ends_at", engagement.booked_starts_at)
      .limit(1);

    // Someone else may be paying for a time that was let go: their hold counts too.
    const { data: holds } = letGo
      ? await service
        .from("scheduling_holds")
        .select("id")
        .eq("tenant_id", tenantId)
        .is("released_at", null)
        .gt("expires_at", new Date().toISOString())
        .lt("starts_at", engagement.booked_ends_at)
        .gt("ends_at", engagement.booked_starts_at)
        .limit(1)
      : { data: null };
    const past = letGo && new Date(engagement.booked_starts_at as string).getTime() <= Date.now();

    if ((conflicts && conflicts.length > 0) || (holds && holds.length > 0) || past) {
      await service
        .from("engagements")
        .update({
          status: "cancelled",
          cancelled_at: new Date().toISOString(),
          cancellation_reason: "slot_taken_on_payment",
        })
        .eq("id", engagementId)
        .eq("status", "pending_payment");

      if (!(await auditExists(service, tenantId, "payment_activation_skipped", engagementId))) {
        await service.from("audit_log").insert({
          tenant_id: tenantId,
          action: "payment_activation_skipped",
          entity_type: "engagement",
          entity_id: engagementId,
          after_state: {
            reason: "slot_taken",
            conflicting_engagement_id: conflicts?.[0]?.id ?? null,
          },
        });
      }
      return { status: "cancelled", waiverDeadline: null, skipped: true, timeGone: true };
    }
  }

  let engagementStatus = "active";
  let waiverDeadline: string | null = null;

  const { data: offeringRow } = await service
    .from("offerings")
    .select("waiver_required")
    .eq("id", engagement?.offering_id)
    .single();

  if (offeringRow?.waiver_required) {
    const { satisfied } = await engagementHasSignedWaiver(service, engagementId, tenantId, {
      requireActiveTemplateMatch: false,
    });
    if (!satisfied) {
      engagementStatus = "pending_waiver";
      waiverDeadline = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    }
  }

  await service
    .from("engagements")
    .update({
      status: engagementStatus,
      billing_status: "current",
      payment_received_at: new Date().toISOString(),
      payment_dunning_attempt_count: 0,
      payment_dunning_next_at: null,
      ...(waiverDeadline ? { waiver_deadline: waiverDeadline } : {}),
      ...(letGo ? { cancelled_at: null, cancellation_reason: null } : {}),
    })
    .eq("id", engagementId)
    .eq("status", letGo ? "cancelled" : "pending_payment");

  return { status: engagementStatus, waiverDeadline, skipped: false };
}

async function monthlyPlanNotMade(service: SupabaseClient, tenantId: string, engagementId: string, err: unknown): Promise<void> {
  const reason = err instanceof Error ? err.message : "Unknown error";
  console.error("[finalise-payment] monthly plan not made:", engagementId, reason);
  await reportEdgeError(err, "finalise-payment", { step: "monthly_plan" });
  const { error } = await service.from("audit_log").insert({
    tenant_id: tenantId,
    action: "monthly_plan_not_made",
    entity_type: "engagement",
    entity_id: engagementId,
    after_state: { reason },
  });
  if (error) console.error("[finalise-payment] audit_log:", error.message);
}

async function ensureRecurringScheduleStub(
  service: SupabaseClient,
  engagementId: string,
  tenantId: string,
  billingAccountId: string,
): Promise<void> {
  const existing = mustRead(
    await service.from("billing_schedules").select("id").eq("engagement_id", engagementId).maybeSingle(),
    "the monthly plan",
  );
  if (existing) return;

  const offering = mustRead(
    await service.from("engagements").select("offering_id, own_monthly_minor").eq("id", engagementId).maybeSingle(),
    "the enrolment",
  );
  if (!offering) return;

  const offeringRow = mustRead(
    await service.from("offerings").select("billing_mode").eq("id", offering.offering_id).maybeSingle(),
    "the class",
  );
  if (offeringRow?.billing_mode !== "recurring") return;

  // Term pricing: the whole term paid up front needs no monthly plan; monthly payments are the
  // term's equal payments, one per month with a class, and stop after the last one.
  const term = await savedTermPrice(service, engagementId);
  if (term) {
    if (term.plan === "upfront" || term.months.length < 2) return;
    const discount = await loadEngagementDiscount(service, engagementId);
    const { error } = await service.from("billing_schedules").insert({
      tenant_id: tenantId,
      engagement_id: engagementId,
      billing_account_id: billingAccountId,
      next_billing_date: monthAfter(term.months[0]),
      last_period: term.months[term.months.length - 1],
      amount_minor: termMonthlyPayment(term.monthlyMinor, discount),
      amount_note: termAmountNote(term),
      status: "active",
    });
    if (error) throw new Error(`Could not save the monthly plan: ${error.message}`);
    return;
  }

  const now = new Date();
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const nextBillingDate = nextMonth.toISOString().slice(0, 10);

  const { error } = await service.from("billing_schedules").insert({
    tenant_id: tenantId,
    engagement_id: engagementId,
    billing_account_id: billingAccountId,
    next_billing_date: nextBillingDate,
    // The client's own price a month, when the studio set one; else the class price applies.
    ...(offering.own_monthly_minor ? { amount_minor: offering.own_monthly_minor, amount_note: "Own price a month" } : {}),
    status: "active",
  });
  if (error) throw new Error(`Could not save the monthly plan: ${error.message}`);
}

export async function finalisePayment(
  service: SupabaseClient,
  params: FinalisePaymentParams,
): Promise<void> {
  const paymentId = params.paymentRow.id;
  const auditAction =
    params.chargeType === "renewal" ? "renewal_payment_succeeded" : "payment_succeeded";

  if (!(await auditExists(service, params.tenantId, auditAction, paymentId))) {
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: auditAction,
      entity_type: "payment",
      entity_id: paymentId,
      actor_id: params.actorUserId ?? null,
      after_state: { charge_type: params.chargeType, engagement_id: params.engagementId },
    });
  }

  if (params.chargeType === "renewal") {
    if (!params.billingScheduleId) {
      throw new Error("billingScheduleId required for renewal finalise");
    }
    if (!params.monthNotYetPaid) {
      await advanceBillingSchedule(service, params.billingScheduleId, new Date(), {
        paidForPeriod: params.paidForPeriod,
      });
    }
  } else {
    const { status, waiverDeadline, skipped, timeGone } = await activateInitialEngagement(
      service,
      params.tenantId,
      params.engagementId,
    );

    // Paid for a time that went to someone else, at a package that lets unpaid time go: the money
    // goes back by itself and both sides are told. Other packages: the studio decides, as before.
    if (timeGone) {
      await returnLatePayment(service, { tenantId: params.tenantId, engagementId: params.engagementId }).catch((err) =>
        console.error("[finalise-payment] late payment:", err instanceof Error ? err.message : err)
      );
    }

    if (!skipped) {
      const { data: engagement } = await service
        .from("engagements")
        .select("billing_account_id")
        .eq("id", params.engagementId)
        .single();

      if (engagement?.billing_account_id) {
        // Never in the way of the payment that just came in: a plan that can't be made now is
        // reported and kept in audit_log, instead of made with the wrong price.
        await ensureRecurringScheduleStub(
          service,
          params.engagementId,
          params.tenantId,
          engagement.billing_account_id as string,
        ).catch((err) => monthlyPlanNotMade(service, params.tenantId, params.engagementId, err));
      }

      // A booking paid by deposit: the rest becomes a payment due on the day. Never in the
      // way of the booking: a failure is saved (audit_log) and retried by the daily payment
      // reminders run, so the rest still reaches Owed to you.
      const balanceParams = { tenantId: params.tenantId, engagementId: params.engagementId, paymentId };
      try {
        // One quick second try; if it still fails, the daily reminders run tries again.
        await ensureBookingBalance(service, balanceParams).catch(() => ensureBookingBalance(service, balanceParams));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error("[finalise-payment] booking balance:", message);
        await recordBookingBalanceFailure(service, {
          tenantId: params.tenantId,
          engagementId: params.engagementId,
          paymentId,
          message,
        });
      }

      await sendConfirmationEmail(service, {
        tenantId: params.tenantId,
        paymentId,
        engagementId: params.engagementId,
        engagementStatus: status,
        waiverDeadline,
      });

      // Push confirmed appointment bookings to Google Calendar (best-effort, non-blocking).
      if (status === "active" || status === "pending_waiver") {
        await syncBookingEventInsert(service, params.tenantId, params.engagementId);
      }
    }
  }

  if (!params.skipDocumentEnqueue) {
    // Bundled providers (Grow) may have already written the document via the invoice
    // webhook before this finalise ran. Skip enqueue when the document already exists to
    // avoid a duplicate document_queue row / double issuance.
    const { data: paymentDoc } = await service
      .from("payments")
      .select("external_document_id")
      .eq("id", paymentId)
      .maybeSingle();

    if (!paymentDoc?.external_document_id) {
      await enqueueDocument(service, {
        tenantId: params.tenantId,
        paymentId,
        documentKind: "sale",
      });

      // Mock invoicing is instant and dev/CI-only, and there is no cron worker draining the
      // queue locally, so issue the document inline to complete the full flow synchronously.
      // Real providers (grow/green_invoice) still issue async via the webhook/worker.
      const { data: invTenant } = await service
        .from("tenants")
        .select("invoicing_provider")
        .eq("id", params.tenantId)
        .maybeSingle();

      if (invTenant?.invoicing_provider === "mock") {
        const { data: queueRow } = await service
          .from("document_queue")
          .select("id, tenant_id, payment_id, document_kind, attempts, status")
          .eq("payment_id", paymentId)
          .eq("document_kind", "sale")
          .in("status", ["pending", "processing"])
          .maybeSingle();

        if (queueRow) {
          const { processQueueRow } = await import("../invoicing/process-queue-row.ts");
          await processQueueRow(service, queueRow as Parameters<typeof processQueueRow>[1]);
        }
      }
    }
  }

  if (params.chargeType === "renewal") {
    await sendConfirmationEmail(service, {
      tenantId: params.tenantId,
      paymentId,
      engagementId: params.engagementId,
      engagementStatus: "active",
      waiverDeadline: null,
    });
  }
}
