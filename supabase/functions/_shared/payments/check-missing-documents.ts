import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { resolveTenantAdminNotificationEmails } from "../enrolment-recipient.ts";
import { resolveTenantSender, TENANT_SENDER_COLUMNS, type TenantSender, type TenantSenderInput } from "../notification-from.ts";
import { sendHtmlEmail } from "../email-client.ts";
import { formatCurrency } from "../email-dist/format.js";
import {
  PAYMENT_DOCUMENT_ADMIN_EMAIL_SENT,
  paymentIntro,
  sendPaymentDocumentAdminEmail,
  studioEmailHtml,
} from "./send-payment-document-admin-email.ts";
import { clientDocumentKind, DOCUMENT_SETTING_COLUMNS } from "./document-word.ts";
import { copyIn } from "../email-dist/i18n/copy.js";
import { languageOf, type Language } from "../email-dist/i18n/languages.js";
import type { DocumentWord } from "../email-dist/documentKind.js";
import { tenantBaseUrl } from "../tenant-url.ts";
import {
  PAYMENT_DOCUMENT_CLIENT_EMAIL_SENT,
  paymentNeedsClientDocumentEmail,
  sendPaymentDocumentClientEmail,
} from "./send-payment-document-client-email.ts";
import { currencyOf } from "../email-dist/currency.js";

/** Succeeded payments without a tax doc after this grace period are alerted. */
export const MISSING_DOCUMENT_GRACE_MINUTES = 30;
export const MISSING_DOCUMENT_BATCH_LIMIT = 50;

export const PAYMENT_DOCUMENT_MISSING_ALERT_SENT = "payment_document_missing_alert_sent";
export const PAYMENT_DOCUMENT_MISSING_ALERT_FAILED = "payment_document_missing_alert_failed";
export const PAYMENT_DOCUMENT_MISSING_ALERT_SKIPPED = "payment_document_missing_alert_skipped";

async function auditExists(
  service: SupabaseClient,
  tenantId: string,
  action: string,
  paymentId: string,
): Promise<boolean> {
  const { data } = await service
    .from("audit_log")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("action", action)
    .eq("entity_id", paymentId)
    .limit(1)
    .maybeSingle();
  return Boolean(data);
}

async function isRecordedNotIssued(service: SupabaseClient, paymentId: string): Promise<boolean> {
  const { data } = await service
    .from("document_queue")
    .select("id")
    .eq("payment_id", paymentId)
    .eq("status", "not_issued")
    .limit(1)
    .maybeSingle();
  return Boolean(data);
}

async function alertAdminsMissingDocument(
  service: SupabaseClient,
  payment: {
    id: string;
    tenant_id: string;
    person_id?: string | null;
    total_amount_minor: number;
    currency: string;
    paid_at: string | null;
    provider: string | null;
    engagement_id: string | null;
    offering_id: string | null;
  },
): Promise<"sent" | "failed" | "skipped"> {
  if (
    await auditExists(
      service,
      payment.tenant_id,
      PAYMENT_DOCUMENT_MISSING_ALERT_SENT,
      payment.id,
    )
  ) {
    return "sent";
  }

  const { data: tenant } = await service
    .from("tenants")
    .select(`name, language_default, primary_color, ${DOCUMENT_SETTING_COLUMNS}, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", payment.tenant_id)
    .maybeSingle();

  let sender: TenantSender;
  try {
    sender = resolveTenantSender(tenant as unknown as TenantSenderInput);
  } catch (error) {
    await service.from("audit_log").insert({
      tenant_id: payment.tenant_id,
      action: PAYMENT_DOCUMENT_MISSING_ALERT_SKIPPED,
      entity_type: "payment",
      entity_id: payment.id,
      after_state: {
        reason: "sender_not_configured",
        message: error instanceof Error ? error.message : String(error),
      },
    });
    return "skipped";
  }

  const adminEmails = await resolveTenantAdminNotificationEmails(service, payment.tenant_id);
  if (adminEmails.length === 0) {
    await service.from("audit_log").insert({
      tenant_id: payment.tenant_id,
      action: PAYMENT_DOCUMENT_MISSING_ALERT_SKIPPED,
      entity_type: "payment",
      entity_id: payment.id,
      after_state: { reason: "no_tenant_admin_email" },
    });
    return "skipped";
  }

  let offeringName: string | null = null;
  if (payment.offering_id) {
    const { data: offering } = await service
      .from("offerings")
      .select("name")
      .eq("id", payment.offering_id)
      .maybeSingle();
    offeringName = (offering?.name as string | null) ?? null;
  }

  let clientName = "";
  if (payment.person_id) {
    const { data: person } = await service.from("people").select("name").eq("id", payment.person_id).maybeSingle();
    clientName = ((person?.name as string | null) ?? "").trim();
  }
  const language = languageOf(tenant?.language_default, "he");
  const base = tenantBaseUrl(tenant as unknown as { subdomain: string; custom_domain?: string | null });
  const { subject, html } = renderMissingDocumentEmail({
    language,
    clientName,
    what: offeringName ?? "",
    amount: formatCurrency(payment.total_amount_minor, currencyOf(payment.currency), language),
    // Nothing was issued yet: the studio's setting says what should have been.
    docWord: clientDocumentKind(tenant) ?? "document",
    paymentUrl: payment.person_id
      ? `${base}/admin/people/${encodeURIComponent(payment.person_id)}`
      : `${base}/admin/finance/payments`,
    buttonColor: (tenant?.primary_color as string | null) ?? "#76335a",
  });

  const sentTo: string[] = [];
  const failed: Array<{ email: string; message: string }> = [];

  for (const adminEmail of adminEmails) {
    try {
      await sendHtmlEmail({
        to: adminEmail,
        from: sender.from,
        replyTo: sender.replyTo,
        subject,
        html,
      });
      sentTo.push(adminEmail);
    } catch (err) {
      failed.push({
        email: adminEmail,
        message: err instanceof Error ? err.message : String(err),
      });
      console.error("[check-missing-documents] alert failed:", adminEmail, err);
    }
  }

  if (sentTo.length > 0) {
    await service.from("audit_log").insert({
      tenant_id: payment.tenant_id,
      action: PAYMENT_DOCUMENT_MISSING_ALERT_SENT,
      entity_type: "payment",
      entity_id: payment.id,
      after_state: {
        recipient_emails: sentTo,
        grace_minutes: MISSING_DOCUMENT_GRACE_MINUTES,
        ...(failed.length > 0 ? { failed } : {}),
      },
    });
    return "sent";
  }

  await service.from("audit_log").insert({
    tenant_id: payment.tenant_id,
    action: PAYMENT_DOCUMENT_MISSING_ALERT_FAILED,
    entity_type: "payment",
    entity_id: payment.id,
    after_state: { failed },
  });
  return "failed";
}

export type CheckMissingDocumentsResult = {
  missingScanned: number;
  missingAlerted: number;
  missingFailed: number;
  missingSkipped: number;
  adminEmailRetried: number;
  adminEmailSent: number;
  clientEmailRetried: number;
  clientEmailSent: number;
};

/**
 * 1) Alert admins for succeeded payments missing tax docs past the grace window.
 * 2) Retry admin invoice emails when a document exists but `_sent` audit is missing.
 * 3) Same for the client receipt email on offline (cash / bank) payments.
 */
export async function runCheckMissingDocuments(
  service: SupabaseClient,
): Promise<CheckMissingDocumentsResult> {
  const cutoff = new Date(
    Date.now() - MISSING_DOCUMENT_GRACE_MINUTES * 60 * 1000,
  ).toISOString();

  const result: CheckMissingDocumentsResult = {
    missingScanned: 0,
    missingAlerted: 0,
    missingFailed: 0,
    missingSkipped: 0,
    adminEmailRetried: 0,
    adminEmailSent: 0,
    clientEmailRetried: 0,
    clientEmailSent: 0,
  };

  // Studios with invoicing off never get tax documents, so a payment without one is
  // expected there. Leave them out of the scan entirely (also keeps their rows from
  // filling the batch and starving other studios' alerts).
  const { data: noDocTenants, error: noDocError } = await service
    .from("tenants")
    .select("id")
    .eq("invoicing_provider", "none");
  if (noDocError) throw noDocError;
  const noDocTenantIds = (noDocTenants ?? []).map((t) => t.id as string);

  let missingQuery = service
    .from("payments")
    .select(
      "id, tenant_id, person_id, total_amount_minor, currency, paid_at, provider, engagement_id, offering_id",
    )
    .eq("status", "succeeded")
    .is("external_document_id", null)
    // "Make it later": the studio chose to make it itself; it waits in Needs a receipt, no alert.
    .eq("receipt_later", false)
    .lt("paid_at", cutoff);
  if (noDocTenantIds.length > 0) {
    missingQuery = missingQuery.not("tenant_id", "in", `(${noDocTenantIds.join(",")})`);
  }
  const { data: missingRows, error: missingError } = await missingQuery
    .order("paid_at", { ascending: true })
    .limit(MISSING_DOCUMENT_BATCH_LIMIT);

  if (missingError) throw missingError;

  result.missingScanned = missingRows?.length ?? 0;

  for (const row of missingRows ?? []) {
    // Recorded as not issued (Grow / iCount / Invoice4U have no standalone documents): the
    // finance page lists it; an alert would only repeat that.
    if (await isRecordedNotIssued(service, row.id as string)) continue;
    const outcome = await alertAdminsMissingDocument(service, row as {
      id: string;
      tenant_id: string;
      total_amount_minor: number;
      currency: string;
      paid_at: string | null;
      provider: string | null;
      engagement_id: string | null;
      offering_id: string | null;
    });
    if (outcome === "sent") result.missingAlerted += 1;
    else if (outcome === "failed") result.missingFailed += 1;
    else result.missingSkipped += 1;
  }

  // Retry admin invoice emails for recorded docs that never got `_sent`.
  const { data: documented, error: documentedError } = await service
    .from("payments")
    .select("id, tenant_id, provider, payment_method")
    .eq("status", "succeeded")
    .not("external_document_id", "is", null)
    .order("invoice_issued_at", { ascending: true })
    .limit(MISSING_DOCUMENT_BATCH_LIMIT);

  if (documentedError) throw documentedError;

  for (const row of documented ?? []) {
    const paymentId = row.id as string;
    const tenantId = row.tenant_id as string;
    if (!(await auditExists(service, tenantId, PAYMENT_DOCUMENT_ADMIN_EMAIL_SENT, paymentId))) {
      result.adminEmailRetried += 1;
      const sendResult = await sendPaymentDocumentAdminEmail(service, {
        tenantId,
        paymentId,
      });
      if (sendResult.sent) result.adminEmailSent += 1;
    }

    // Offline receipts: the app is the only one that tells the client.
    const needsClientEmail = paymentNeedsClientDocumentEmail({
      provider: (row.provider as string | null) ?? null,
      payment_method: (row.payment_method as string | null) ?? null,
    });
    if (
      needsClientEmail &&
      !(await auditExists(service, tenantId, PAYMENT_DOCUMENT_CLIENT_EMAIL_SENT, paymentId))
    ) {
      result.clientEmailRetried += 1;
      const clientResult = await sendPaymentDocumentClientEmail(service, { tenantId, paymentId });
      if (clientResult.sent) result.clientEmailSent += 1;
    }
  }

  return result;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Pure renderer (covered by tests): a payment came in but no document reached us. Polite, in the
 * studio's language, nothing internal (no ids, no provider codes).
 */
export function renderMissingDocumentEmail(input: {
  language: Language;
  clientName: string;
  what: string;
  amount: string;
  docWord: DocumentWord;
  paymentUrl: string;
  buttonColor: string;
}): { subject: string; html: string } {
  const t = copyIn(input.language);
  const k = "payment_document_missing";
  const intro = paymentIntro(t, {
    amount: escapeHtml(input.amount),
    client: escapeHtml(input.clientName),
    what: escapeHtml(input.what),
  });
  return {
    subject: t(`${k}.subject_${input.docWord}`),
    html: studioEmailHtml({
      language: input.language,
      paragraphs: [intro, t(`${k}.line_${input.docWord}`)],
      button: { label: t("payment_document_admin.see_payment"), url: input.paymentUrl, color: input.buttonColor },
    }),
  };
}
