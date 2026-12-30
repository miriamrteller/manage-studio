import { reportEdgeError } from "../monitoring.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import {
  resolveTenantSender,
  TENANT_SENDER_COLUMNS,
  type TenantSender,
  type TenantSenderInput,
} from "../notification-from.ts";
import { EMAIL_TEMPLATE_NAMES, sendRenderedEmail } from "../email-send.ts";
import { paymentReplyTo } from "../email-reply/reply-address.ts";
import { resolveEmailLanguage } from "../resolve-email-language.ts";
import {
  buildDunningKey,
  hasDunningNotificationBeenSent,
} from "./dunning-idempotency.ts";
import {
  buildDunningEmailContext,
  type DunningKind,
  type OfflineDunningInput,
} from "./build-dunning-email-context.ts";

export async function sendPaymentDunningReminder(
  service: SupabaseClient,
  input: {
    kind: DunningKind;
    tenantId: string;
    engagementId: string;
    /** Renewal: the monthly schedule whose month is due. */
    billingScheduleId?: string;
    offeringId: string;
    personId: string;
    subjectId: string;
    attemptCount: number;
    nextActionAt: string | null;
    paymentUrl: string;
    recipientPersonId?: string;
    linkExpiresAt?: Date;
    /** Pay-at-the-studio tenant: no pay link; the studio's instructions instead. */
    offline?: OfflineDunningInput;
  },
): Promise<{ sent: boolean; skipped?: string }> {
  const dunningKey = buildDunningKey(input.kind, input.subjectId, input.attemptCount);

  if (await hasDunningNotificationBeenSent(service, input.tenantId, dunningKey)) {
    return { sent: false, skipped: "already_sent" };
  }

  if (!input.offline && (!input.paymentUrl || input.paymentUrl === "#")) {
    return { sent: false, skipped: "no_app_url" };
  }

  const { data: tenant } = await service
    .from("tenants")
    .select(
      `name, language_default, primary_color, accent_color, ${TENANT_SENDER_COLUMNS}`,
    )
    .eq("id", input.tenantId)
    .single();

  if (!tenant) {
    return { sent: false, skipped: "tenant_not_found" };
  }

  const language = await resolveEmailLanguage(service, {
    tenantId: input.tenantId,
    personId: input.recipientPersonId ?? input.personId,
    tenantDefault: tenant.language_default as string | null,
  });

  // An amount we couldn't look up is never guessed in an email: no email this time, and we are told.
  let context: Awaited<ReturnType<typeof buildDunningEmailContext>>;
  try {
    context = await buildDunningEmailContext(service, {
      kind: input.kind,
      tenantId: input.tenantId,
      engagementId: input.engagementId,
      billingScheduleId: input.billingScheduleId,
      offeringId: input.offeringId,
      personId: input.personId,
      attemptCount: input.attemptCount,
      nextActionAt: input.nextActionAt,
      paymentUrl: input.paymentUrl,
      language,
      linkExpiresAt: input.linkExpiresAt,
      offline: input.offline,
    });
  } catch (err) {
    console.error("[dunning-reminder] amount not read:", err instanceof Error ? err.message : err);
    await reportEdgeError(err, "payment-dunning-reminder", { kind: input.kind });
    return { sent: false, skipped: "amount_not_read" };
  }

  if (!context) {
    return { sent: false, skipped: "no_recipient" };
  }

  const recipientPersonId = input.recipientPersonId ?? context.recipientPersonId;

  const { data: prefs } = await service
    .from("contact_preferences")
    .select("email_opted_in")
    .eq("tenant_id", input.tenantId)
    .eq("person_id", recipientPersonId)
    .maybeSingle();

  if (prefs?.email_opted_in === false) {
    return { sent: false, skipped: "email_opted_out" };
  }

  let sender: TenantSender;
  try {
    sender = resolveTenantSender(tenant as unknown as TenantSenderInput);
  } catch {
    return { sent: false, skipped: "sender_not_configured" };
  }

  const emailVariables = {
    ...context.variables,
    dunning_key: dunningKey,
    dunning_kind: input.kind,
  };

  try {
    const result = await sendRenderedEmail({
      to: context.recipientEmail,
      from: sender.from,
      // Unpaid place: a reply with a payment screenshot is saved on it (owner, 24 Dec 2026).
      replyTo: input.kind === "enrolment_unpaid"
        ? await paymentReplyTo(service, input.tenantId, { engagement_id: input.engagementId }, sender.replyTo)
        : sender.replyTo,
      renderInput: {
        templateName: EMAIL_TEMPLATE_NAMES.PAYMENT_REMINDER,
        language,
        schoolName: tenant.name as string,
        tenantColors: {
          primary_color: tenant.primary_color as string | null,
          accent_color: tenant.accent_color as string | null,
        },
        variables: emailVariables,
      },
    });

    const { error: insertError } = await service.from("notification_log").insert({
      tenant_id: input.tenantId,
      recipient_person_id: recipientPersonId,
      recipient_email: context.recipientEmail,
      channel: "email",
      template_name: "payment_reminder",
      variables: emailVariables,
      external_msg_id: result.id,
      status: "sent",
      sent_at: new Date().toISOString(),
    });

    if (insertError?.code === "23505") {
      return { sent: false, skipped: "already_sent" };
    }

    return { sent: true };
  } catch (err) {
    const failureReason = err instanceof Error ? err.message : "Email delivery failed";

    await service.from("notification_log").insert({
      tenant_id: input.tenantId,
      recipient_person_id: recipientPersonId,
      recipient_email: context.recipientEmail,
      channel: "email",
      template_name: "payment_reminder",
      variables: emailVariables,
      status: "failed",
      failure_reason: failureReason,
      sent_at: null,
    });
    // Best effort: a failed log write must not mask the send failure.

    return { sent: false, skipped: "send_failed" };
  }
}
