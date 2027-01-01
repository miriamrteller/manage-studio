import { DatabaseFailedError, mustRead, mustReadTwice } from "../edge-runtime/must-read.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { makeMonthlyPlan } from "./monthly-plan.ts";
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
import { UNPAID_RELEASED } from "../email-dist/bookingChange.js";
import { recordLatePaymentFailure, returnLatePayment } from "../booking-late-payment.ts";

async function auditExists(
  service: SupabaseClient,
  tenantId: string,
  action: string,
  entityId: string,
): Promise<boolean> {
  const data = mustRead(
    await service
      .from("audit_log")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("action", action)
      .eq("entity_id", entityId)
      .limit(1)
      .maybeSingle(),
    "whether this payment was finished before",
  );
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
      history: { client: service, tenantId: params.tenantId, variables: { engagement_id: params.engagementId } },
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
  // Not being able to look is never "nothing to do": they paid, and would get no place.
  const readEngagement = () =>
    mustReadTwice(
      () =>
        service
          .from("engagements")
          .select("status, payment_received_at, offering_id, booked_starts_at, booked_ends_at, cancellation_reason")
          .eq("id", engagementId)
          .single(),
      "the enrolment that was paid",
    );
  let engagement = await readEngagement();

  // The package lets an unpaid time go, and the client's payment came just after: the booking
  // comes back when its time is still free (and still ahead). Otherwise the money goes back.
  // It is checked and taken back under the studio's lock, so a new booking or a move for the
  // same time at the same moment can't take it too.
  if (engagement?.status === "cancelled" && engagement.cancellation_reason === UNPAID_RELEASED) {
    const { data: takenBack, error: takeBackErr } = await service.rpc("take_back_released_booking", {
      p_tenant_id: tenantId,
      p_engagement_id: engagementId,
    });
    // They paid: not being able to check is never "the time is gone".
    if (takeBackErr) throw new Error(`Could not bring back the booking that was paid: ${takeBackErr.message}`);
    if (takenBack === "taken" || takenBack === "past") {
      if (!(await auditExists(service, tenantId, "payment_activation_skipped", engagementId))) {
        const { error: auditErr } = await service.from("audit_log").insert({
          tenant_id: tenantId,
          action: "payment_activation_skipped",
          entity_type: "engagement",
          entity_id: engagementId,
          after_state: { reason: takenBack === "past" ? "time_passed" : "slot_taken", conflicting_engagement_id: null },
        });
        // Tried again with the payment notice (the booking stays let go, so the same answer comes back).
        if (auditErr) throw new Error(`Could not note the paid booking whose time went: ${auditErr.message}`);
      }
      return { status: "cancelled", waiverDeadline: null, skipped: true, timeGone: true };
    }
    if (takenBack === "not_released") {
      // Changed since we looked: another notice for the same payment brought it back first (or the
      // studio changed it). Look again and go on from what it is now; never a refund on this.
      engagement = await readEngagement();
    } else if (takenBack === "ok") {
      // Pending payment again: the rest finishes it like any booking being paid.
      engagement.status = "pending_payment";
      engagement.cancellation_reason = null;
    } else {
      throw new Error(`Unexpected answer bringing back the booking that was paid: ${String(takenBack)}`);
    }
  }

  if (
    engagement?.status === "active" ||
    (engagement?.status === "pending_waiver" && engagement.payment_received_at)
  ) {
    return { status: engagement.status as string, waiverDeadline: null, skipped: false };
  }

  // Late payment after hold expiry (or withdraw) must not revive the booking.
  if (engagement?.status === "cancelled" || engagement?.status === "withdrawn") {
    // Set aside by an earlier notice for this payment because its time was taken: that is still
    // true, so the money is sorted out again from here (returnLatePayment is safe to run again),
    // never lost because the first notice stopped half way.
    const timeTaken = engagement.status === "cancelled" && engagement.cancellation_reason === "slot_taken_on_payment";
    if (!(await auditExists(service, tenantId, "payment_activation_skipped", engagementId))) {
      const { error: auditErr } = await service.from("audit_log").insert({
        tenant_id: tenantId,
        action: "payment_activation_skipped",
        entity_type: "engagement",
        entity_id: engagementId,
        after_state: timeTaken
          ? { reason: "slot_taken", conflicting_engagement_id: null }
          : { reason: "terminal_status", status: engagement.status },
      });
      // The daily retry finds a late payment by this note: without it, try again with the notice.
      if (auditErr && timeTaken) throw new Error(`Could not note the paid booking whose time went: ${auditErr.message}`);
      if (auditErr) console.error("[finalise-payment] activation note:", auditErr.message, engagementId);
    }
    return { status: engagement.status as string, waiverDeadline: null, skipped: true, ...(timeTaken ? { timeGone: true } : {}) };
  }

  if (engagement?.status !== "pending_payment") {
    if (!(await auditExists(service, tenantId, "payment_activation_skipped", engagementId))) {
      const { error: auditErr } = await service.from("audit_log").insert({
        tenant_id: tenantId,
        action: "payment_activation_skipped",
        entity_type: "engagement",
        entity_id: engagementId,
        after_state: {
          reason: "unexpected_status",
          status: engagement?.status ?? null,
        },
      });
      if (auditErr) console.error("[finalise-payment] activation note:", auditErr.message, engagementId);
    }
    return {
      status: (engagement?.status as string) ?? "unknown",
      waiverDeadline: null,
      skipped: true,
    };
  }

  // Appointment: refuse activation if another booking already owns the slot.
  if (engagement?.booked_starts_at && engagement.booked_ends_at) {
    const { data: conflicts, error: conflictsErr } = await service
      .from("engagements")
      .select("id")
      .eq("tenant_id", tenantId)
      .neq("id", engagementId)
      .not("booked_starts_at", "is", null)
      .in("status", ["pending_payment", "active", "pending_waiver"])
      .lt("booked_starts_at", engagement.booked_ends_at)
      .gt("booked_ends_at", engagement.booked_starts_at)
      .limit(1);
    // They paid: not being able to look is never "someone else has it".
    if (conflictsErr) throw new Error(`Could not check the paid booking's time: ${conflictsErr.message}`);

    if (conflicts && conflicts.length > 0) {
      const { data: cancelledRows, error: cancelErr } = await service
        .from("engagements")
        .update({
          status: "cancelled",
          cancelled_at: new Date().toISOString(),
          cancellation_reason: "slot_taken_on_payment",
        })
        .eq("id", engagementId)
        .eq("status", "pending_payment")
        .select("id");
      // Never "the time is gone" unless this booking really was let go here: a booking another
      // notice finished a moment ago is kept, and its money is never given back.
      if (cancelErr) throw new Error(`Could not set aside the paid booking whose time was taken: ${cancelErr.message}`);
      if ((cancelledRows ?? []).length === 0) {
        const now = await readEngagement();
        return {
          status: (now?.status as string) ?? "unknown",
          waiverDeadline: null,
          skipped: !(now?.status === "active" || now?.status === "pending_waiver"),
        };
      }

      if (!(await auditExists(service, tenantId, "payment_activation_skipped", engagementId))) {
        const { error: auditErr } = await service.from("audit_log").insert({
          tenant_id: tenantId,
          action: "payment_activation_skipped",
          entity_type: "engagement",
          entity_id: engagementId,
          after_state: {
            reason: "slot_taken",
            conflicting_engagement_id: conflicts?.[0]?.id ?? null,
          },
        });
        // The daily retry finds a late payment by this note. Without it the notice is tried again,
        // and the booking, now set aside, comes back as a time that was taken (above).
        if (auditErr) throw new Error(`Could not note the paid booking whose time went: ${auditErr.message}`);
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
    })
    .eq("id", engagementId)
    .eq("status", "pending_payment");

  return { status: engagementStatus, waiverDeadline, skipped: false };
}

export async function finalisePayment(
  service: SupabaseClient,
  params: FinalisePaymentParams,
): Promise<void> {
  const paymentId = params.paymentRow.id;
  const auditAction =
    params.chargeType === "renewal" ? "renewal_payment_succeeded" : "payment_succeeded";
  const firstTime = !(await auditExists(service, params.tenantId, auditAction, paymentId));

  // A renewal's month is settled before anything else, so a delivery cut short here is finished by
  // the next one with the same month (#1388).
  let paidForPeriod = params.paidForPeriod;
  if (params.chargeType === "renewal") {
    if (!params.billingScheduleId) {
      throw new Error("billingScheduleId required for renewal finalise");
    }
    paidForPeriod ??= (await renewalMonth(service, paymentId, params.billingScheduleId, firstTime)) ?? undefined;
  }

  if (firstTime) {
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
    if (!paidForPeriod) {
      // Finalised before, with no month saved: the plan was moved on (or not) then. Moving it now
      // would pay a month this payment was never for.
      console.warn("[finalisePayment] renewal delivered again with no month saved; plan left as it is", paymentId);
    } else if (!params.monthNotYetPaid) {
      await advanceBillingSchedule(service, params.billingScheduleId!, new Date(), { paidForPeriod });
    }
  } else {
    const { status, waiverDeadline, skipped, timeGone } = await activateInitialEngagement(
      service,
      params.tenantId,
      params.engagementId,
    );

    // Paid for a time that went to someone else, at a package that lets unpaid time go: the money
    // goes back by itself and both sides are told. Other packages: the payment is kept and the
    // studio is told clearly, to offer another time or give it back.
    if (timeGone) {
      // Never in the way of the payment that just came in: a failure is saved and the daily
      // payment reminders run tries again, so the money still goes back or the studio is told.
      await returnLatePayment(service, { tenantId: params.tenantId, engagementId: params.engagementId }).catch(
        async (err) => {
          const message = err instanceof Error ? err.message : String(err);
          console.error("[finalise-payment] late payment:", message);
          await recordLatePaymentFailure(service, { tenantId: params.tenantId, engagementId: params.engagementId, message });
        },
      );
    }

    if (!skipped) {
      // Never in the way of the payment that just came in (see monthly-plan.ts).
      await makeMonthlyPlan(service, { tenantId: params.tenantId, engagementId: params.engagementId });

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

/**
 * The month a renewal pays when the caller doesn't say (#1388). Every charge now carries its own
 * month, so this is for one started before that: the month saved on the payment, else, the first
 * time it is finished, the month the plan is on, saved on the payment so a second delivery finds it.
 * A payment finished before with no month saved gets none (null). Never today's date.
 */
async function renewalMonth(
  service: SupabaseClient,
  paymentId: string,
  scheduleId: string,
  firstTime: boolean,
): Promise<string | null> {
  const row = mustRead(
    await service.from("payments").select("paid_for_period").eq("id", paymentId).maybeSingle(),
    "the month this payment is for",
  ) as { paid_for_period?: string | null } | null;
  if (row?.paid_for_period && /^\d{4}-\d{2}$/.test(row.paid_for_period)) return row.paid_for_period;
  if (!firstTime) return null;
  const plan = mustRead(
    await service.from("billing_schedules").select("next_billing_date").eq("id", scheduleId).maybeSingle(),
    "the plan's due month",
  ) as { next_billing_date?: string | null } | null;
  const month = plan?.next_billing_date?.slice(0, 7);
  if (!month || !/^\d{4}-\d{2}$/.test(month)) throw new Error(`Billing schedule not found: ${scheduleId}`);
  // Only where no month is saved yet: a first save wins, and a later one can't change it.
  const { error } = await service.from("payments").update({ paid_for_period: month }).eq("id", paymentId)
    .is("paid_for_period", null);
  if (error) throw new DatabaseFailedError("the month this payment is for", error.message, "save");
  const saved = mustRead(
    await service.from("payments").select("paid_for_period").eq("id", paymentId).maybeSingle(),
    "the month this payment is for",
  ) as { paid_for_period?: string | null } | null;
  return saved?.paid_for_period ?? month;
}
