import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { buildAppointmentConfirmationPayload } from "./build-appointment-confirmation-payload.ts";
import { resolveAdminLinkRecipientEmail } from "./enrolment-recipient.ts";
import {
  resolveTenantSender,
  TENANT_SENDER_COLUMNS,
  type TenantSender,
  type TenantSenderInput,
} from "./notification-from.ts";
import {
  buildAppointmentClientSubject,
  buildAppointmentTenantSubject,
  renderAppointmentClientConfirmationHtml,
  renderAppointmentTenantNotificationHtml,
} from "./render-appointment-confirmation-email.ts";
import { sendHtmlEmail } from "./email-client.ts";
import { signWaiverToken } from "./waiver-token.ts";
import { tenantBaseUrlFor } from "./tenant-url.ts";
import { clientSignInUrlFor } from "./client-login.ts";
import { bookingPageUrl } from "./booking-page-link.ts";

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

export async function sendAppointmentConfirmationEmails(
  service: SupabaseClient,
  params: {
    tenantId: string;
    /** Null: confirmed with nothing to pay (a free code, or a free package). */
    paymentId: string | null;
    engagementId: string;
    engagementStatus: string;
    waiverDeadline: string | null;
  },
): Promise<void> {
  // Each email goes once per payment; a booking with nothing to pay, once per booking.
  const subjectId = params.paymentId ?? params.engagementId;
  const subjectType = params.paymentId ? "payment" : "engagement";
  const pendingWaiver = params.engagementStatus === "pending_waiver";
  let signUrl: string | undefined;

  if (pendingWaiver) {
    const preview = await buildAppointmentConfirmationPayload(service, {
      tenantId: params.tenantId,
      paymentId: params.paymentId,
      engagementId: params.engagementId,
      pendingWaiver: true,
      deadlineDate: params.waiverDeadline ?? undefined,
    });

    const recipientEmail = preview?.recipientEmail ?? await resolveAdminLinkRecipientEmail(
      service,
      params.tenantId,
      params.engagementId,
    );

    if (recipientEmail) {
      const expireAt = params.waiverDeadline
        ? Math.floor(new Date(params.waiverDeadline).getTime() / 1000)
        : Math.floor(Date.now() / 1000) + 7 * 24 * 3600;
      const wt = await signWaiverToken(service, {
        eid: params.engagementId,
        tid: params.tenantId,
        em: recipientEmail,
        exp: expireAt,
      });
      const tenantBase = await tenantBaseUrlFor(service, params.tenantId);
      signUrl = `${tenantBase}/enrol/complete?engagementId=${encodeURIComponent(params.engagementId)}&wt=${wt}`;
    }
  }

  const payload = await buildAppointmentConfirmationPayload(service, {
    tenantId: params.tenantId,
    paymentId: params.paymentId,
    engagementId: params.engagementId,
    pendingWaiver,
    signUrl,
    deadlineDate: params.waiverDeadline ?? undefined,
  });

  if (!payload) {
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: "appointment_confirmation_email_skipped",
      entity_type: subjectType,
      entity_id: subjectId,
      after_state: {
        reason: "missing_payload",
        engagement_id: params.engagementId,
      },
    });
    return;
  }

  const { data: tenantRow } = await service
    .from("tenants")
    .select(`primary_color, accent_color, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", params.tenantId)
    .single();

  if (!tenantRow) {
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: "appointment_confirmation_email_skipped",
      entity_type: subjectType,
      entity_id: subjectId,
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
      action: "appointment_confirmation_email_skipped",
      entity_type: subjectType,
      entity_id: subjectId,
      after_state: {
        reason: "sender_not_configured",
        message: error instanceof Error ? error.message : String(error),
        engagement_id: params.engagementId,
      },
    });
    return;
  }

  const primaryColor = (tenantRow.primary_color as string | null) ?? "#2563eb";

  if (!(await auditExists(service, params.tenantId, "payment_confirmation_email_sent", subjectId))) {
    try {
      // Every booked client has a login: the email signs them straight in (3 days).
      // Any failure: the email goes without the button.
      const signInUrl = await (async () =>
        clientSignInUrlFor(service, {
          tenantId: params.tenantId,
          email: payload.recipientEmail,
          engagementId: params.engagementId,
          tenantBase: await tenantBaseUrlFor(service, params.tenantId),
        }))().catch(() => null);
      if (signInUrl) payload.signInUrl = signInUrl;
      else {
        payload.bookingUrl = (await bookingPageUrl(service, {
          tenantBase: await tenantBaseUrlFor(service, params.tenantId),
          tenantId: params.tenantId,
          engagementId: params.engagementId,
          email: payload.recipientEmail,
          endsAt: payload.endsAt,
        })) ?? undefined;
      }

      await sendHtmlEmail({
        to: payload.recipientEmail,
        history: {
          client: service,
          tenantId: params.tenantId,
          loggedAs: "appointment_confirmation",
          variables: { engagement_id: params.engagementId },
        },
        from: sender.from,
        replyTo: sender.replyTo,
        subject: buildAppointmentClientSubject(payload),
        html: renderAppointmentClientConfirmationHtml(payload, primaryColor),
      });

      await service.from("audit_log").insert({
        tenant_id: params.tenantId,
        action: "payment_confirmation_email_sent",
        entity_type: subjectType,
        entity_id: subjectId,
        after_state: {
          engagement_id: params.engagementId,
          recipient_email: payload.recipientEmail,
          kind: "appointment_client",
        },
      });
    } catch (err) {
      console.error("[sendAppointmentConfirmationEmails] client email failed:", err);
      await service.from("audit_log").insert({
        tenant_id: params.tenantId,
        action: "payment_confirmation_email_failed",
        entity_type: subjectType,
        entity_id: subjectId,
        after_state: {
          engagement_id: params.engagementId,
          recipient_email: payload.recipientEmail,
          kind: "appointment_client",
          message: err instanceof Error ? err.message : String(err),
        },
      });
    }
  }

  if (await auditExists(service, params.tenantId, "appointment_tenant_notification_email_sent", subjectId)) {
    return;
  }

  if (payload.tenantAdminEmails.length === 0) {
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: "appointment_tenant_notification_email_skipped",
      entity_type: subjectType,
      entity_id: subjectId,
      after_state: {
        reason: "no_tenant_admin_email",
        engagement_id: params.engagementId,
      },
    });
    return;
  }

  const tenantHtml = renderAppointmentTenantNotificationHtml(payload, primaryColor);
  const tenantSubject = buildAppointmentTenantSubject(payload);
  const sentTo: string[] = [];
  const failed: Array<{ email: string; message: string }> = [];

  for (const adminEmail of payload.tenantAdminEmails) {
    try {
      await sendHtmlEmail({
        to: adminEmail,
        from: sender.from,
        replyTo: sender.replyTo,
        subject: tenantSubject,
        html: tenantHtml,
      });
      sentTo.push(adminEmail);
    } catch (err) {
      failed.push({
        email: adminEmail,
        message: err instanceof Error ? err.message : String(err),
      });
      console.error("[sendAppointmentConfirmationEmails] tenant email failed:", adminEmail, err);
    }
  }

  if (sentTo.length > 0) {
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: "appointment_tenant_notification_email_sent",
      entity_type: subjectType,
      entity_id: subjectId,
      after_state: {
        engagement_id: params.engagementId,
        recipient_emails: sentTo,
        ...(failed.length > 0 ? { failed } : {}),
      },
    });
  } else {
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: "appointment_tenant_notification_email_failed",
      entity_type: subjectType,
      entity_id: subjectId,
      after_state: {
        engagement_id: params.engagementId,
        failed,
      },
    });
  }
}
