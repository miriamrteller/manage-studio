import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { paymentReplyTo } from "./email-reply/reply-address.ts";
import { ownWordsFor } from "./email-dist/emailTexts.js";
import { resolveTenantSender, TENANT_SENDER_COLUMNS, type TenantSenderInput } from "./notification-from.ts";
import { resolveEnrolmentPaymentEmailDetails } from "./enrolment-payment-email.ts";
import { buildEnrolmentPayUrl } from "./enrolment-pay-url.ts";
import { EMAIL_TEMPLATE_NAMES, sendRenderedEmail } from "./email-send.ts";
import { resolveEmailLanguage } from "./resolve-email-language.ts";

/**
 * Makes a fresh class (or booking) payment link for one place and emails it. One way to send it,
 * for the studio's "Send link" (send-admin-enrolment-link) and for the client's own
 * "Email me a new link" when an old link has stopped working (bug 24 Dec 2026).
 */
export async function sendEnrolmentPayLink(
  service: SupabaseClient,
  input: {
    tenantId: string;
    engagement: { id: string; person_id: string; offering_id: string };
    recipientEmail: string;
    recipientName: string;
    studentName: string;
    appBaseUrl: string;
    skipEmail?: boolean;
  },
): Promise<{ paymentUrl: string; emailSent: boolean; emailError: string | null }> {
  const { tenantId, engagement } = input;
  const { data: tenant } = await service
    .from("tenants")
    .select(`id, name, language_default, primary_color, accent_color, email_texts, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", tenantId)
    .single();
  if (!tenant) throw new Error("Tenant not found");

  const { paymentUrl, linkExpiresAt } = await buildEnrolmentPayUrl(service, {
    appBaseUrl: input.appBaseUrl,
    engagementId: engagement.id,
    tenantId,
    recipientEmail: input.recipientEmail,
  });
  if (input.skipEmail) return { paymentUrl, emailSent: false, emailError: null };

  const sender = (() => {
    try {
      return resolveTenantSender(tenant as unknown as TenantSenderInput);
    } catch {
      return null;
    }
  })();
  // The client's email goes in the client's own language.
  const language = await resolveEmailLanguage(service, {
    tenantId,
    personId: engagement.person_id,
    tenantDefault: tenant.language_default as string | null,
  });
  const own = ownWordsFor((tenant as { email_texts?: unknown } | null)?.email_texts, "enrolment_link", language);
  const paymentDetails = await resolveEnrolmentPaymentEmailDetails(service, {
    tenantId,
    offeringId: engagement.offering_id,
    engagementId: engagement.id,
    studentName: input.studentName,
    language,
    linkExpiresAt,
  }).catch((err) => {
    // The link itself is made: say that only the email could not go.
    console.error("[enrolment-link] price not read:", err instanceof Error ? err.message : err);
    return null;
  });

  if (!sender) return { paymentUrl, emailSent: false, emailError: "Sender email is not configured" };
  if (!paymentDetails) return { paymentUrl, emailSent: false, emailError: "Could not load class pricing for email" };
  try {
    await sendRenderedEmail({
      to: input.recipientEmail,
      history: { client: service, tenantId, loggedAs: "enrolment_link", personId: engagement.person_id, variables: { engagement_id: engagement.id } },
      from: sender.from,
      // A reply with a payment screenshot is saved on the place (owner, 24 Dec 2026).
      replyTo: await paymentReplyTo(service, tenantId, { engagement_id: engagement.id }, sender.replyTo),
      renderInput: {
        templateName: EMAIL_TEMPLATE_NAMES.PAYMENT_REMINDER,
        language,
        schoolName: tenant.name as string,
        tenantColors: {
          primary_color: tenant.primary_color as string | null,
          accent_color: tenant.accent_color as string | null,
        },
        variables: {
          subject: paymentDetails.subject,
          recipientName: input.recipientName,
          enrolledClassName: paymentDetails.className,
          description: paymentDetails.description,
          amountOutstandingFormatted: paymentDetails.amountOutstandingFormatted,
          amountFormatted: paymentDetails.amountOutstandingFormatted,
          paymentUrl,
          dueDate: paymentDetails.dueDate,
          intro: paymentDetails.intro,
          ctaButton: paymentDetails.ctaButton,
          // The studio's own words, in the client's language (owner, 17 Dec 2026).
          ownMessage: own.message,
          ownSignoff: own.signoff,
        },
      },
    });
    return { paymentUrl, emailSent: true, emailError: null };
  } catch (mailErr) {
    return {
      paymentUrl,
      emailSent: false,
      emailError: mailErr instanceof Error ? mailErr.message : "Email delivery failed",
    };
  }
}
