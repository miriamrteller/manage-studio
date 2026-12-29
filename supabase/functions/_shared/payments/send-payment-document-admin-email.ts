import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { resolveTenantAdminNotificationEmails } from "../enrolment-recipient.ts";
import {
  resolveTenantSender,
  TENANT_SENDER_COLUMNS,
  type TenantSender,
  type TenantSenderInput,
} from "../notification-from.ts";
import { sendHtmlEmail } from "../email-client.ts";
import { formatCurrency } from "../email-dist/format.js";
import { currencyOf } from "../email-dist/currency.js";
import { copyIn } from "../email-dist/i18n/copy.js";
import { directionOf, type Language } from "../email-dist/i18n/languages.js";
import { RECEIPT_LANGUAGE_COLUMNS, receiptLanguage } from "../email-dist/receiptLanguage.js";
import { tenantBaseUrl } from "../tenant-url.ts";
import { DOCUMENT_SETTING_COLUMNS, paymentDocumentWord } from "./document-word.ts";
import type { DocumentWord } from "../email-dist/documentKind.js";

export const PAYMENT_DOCUMENT_ADMIN_EMAIL_SENT = "payment_document_admin_email_sent";
export const PAYMENT_DOCUMENT_ADMIN_EMAIL_FAILED = "payment_document_admin_email_failed";
export const PAYMENT_DOCUMENT_ADMIN_EMAIL_SKIPPED = "payment_document_admin_email_skipped";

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

/**
 * Tell every studio admin that a payment came in and its document was issued: who paid, how
 * much, what for, the document number named by the type actually issued, and a button to the
 * payment in OpalSwift. Written in the studio's language.
 * Retries are driven by the missing-document cron until `_sent` is audited.
 */
export async function sendPaymentDocumentAdminEmail(
  service: SupabaseClient,
  params: {
    tenantId: string;
    paymentId: string;
    /**
     * The studio pressed Send with "Email to me" ticked (owner, 29 Dec 2026): send now, even if it
     * went before. Automatic sends leave this off.
     */
    byStudio?: boolean;
  },
): Promise<{ sent: boolean; skipped?: string; to?: string[] }> {
  if (
    !params.byStudio &&
    await auditExists(
      service,
      params.tenantId,
      PAYMENT_DOCUMENT_ADMIN_EMAIL_SENT,
      params.paymentId,
    )
  ) {
    return { sent: true };
  }

  const { data: payment, error: paymentError } = await service
    .from("payments")
    .select(
      "id, tenant_id, person_id, total_amount_minor, currency, external_document_id, external_document_number, issued_document_kind, invoice_url, document_pdf_path, engagement_id, offering_id, paid_at, provider, document_copy_to_studio",
    )
    .eq("id", params.paymentId)
    .eq("tenant_id", params.tenantId)
    .maybeSingle();

  if (paymentError) throw paymentError;
  if (!payment?.external_document_id) {
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: PAYMENT_DOCUMENT_ADMIN_EMAIL_SKIPPED,
      entity_type: "payment",
      entity_id: params.paymentId,
      after_state: { reason: "no_document" },
    });
    return { sent: false, skipped: "no_document" };
  }

  // Receipts made before the studio's copy always went (29 Dec 2026) and marked as not wanting one:
  // never sent on its own now, long after, by the missing-documents check. "Email to me" still sends it.
  if (!params.byStudio && payment.document_copy_to_studio === false) {
    return { sent: false, skipped: "studio_sends_it" };
  }

  const { data: tenant } = await service
    .from("tenants")
    .select(`name, ${RECEIPT_LANGUAGE_COLUMNS}, primary_color, email_every_receipt, ${DOCUMENT_SETTING_COLUMNS}, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", params.tenantId)
    .maybeSingle();

  // "Email me every receipt" is off (Finance). Kept on the payment, so turning the switch on again
  // later never sends the ones made meanwhile.
  if (!params.byStudio && (tenant as { email_every_receipt?: boolean } | null)?.email_every_receipt === false) {
    await service
      .from("payments")
      .update({ document_copy_to_studio: false })
      .eq("id", params.paymentId)
      .eq("tenant_id", params.tenantId);
    return { sent: false, skipped: "switched_off" };
  }

  let sender: TenantSender;
  try {
    sender = resolveTenantSender(tenant as unknown as TenantSenderInput);
  } catch (error) {
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: PAYMENT_DOCUMENT_ADMIN_EMAIL_SKIPPED,
      entity_type: "payment",
      entity_id: params.paymentId,
      after_state: {
        reason: "sender_not_configured",
        message: error instanceof Error ? error.message : String(error),
      },
    });
    return { sent: false, skipped: "sender_not_configured" };
  }

  const adminEmails = await resolveTenantAdminNotificationEmails(service, params.tenantId);
  if (adminEmails.length === 0) {
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: PAYMENT_DOCUMENT_ADMIN_EMAIL_SKIPPED,
      entity_type: "payment",
      entity_id: params.paymentId,
      after_state: { reason: "no_tenant_admin_email" },
    });
    return { sent: false, skipped: "no_tenant_admin_email" };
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
    const { data: person } = await service
      .from("people")
      .select("name")
      .eq("id", payment.person_id)
      .maybeSingle();
    clientName = ((person?.name as string | null) ?? "").trim();
  }

  const language = receiptLanguage(tenant as { country?: string | null } | null);
  const base = tenantBaseUrl(tenant as unknown as { subdomain: string; custom_domain?: string | null });
  const { subject, html } = renderAdminDocumentEmail({
    language,
    clientName,
    what: offeringName ?? "",
    amount: formatCurrency(payment.total_amount_minor as number, currencyOf(payment.currency), language),
    docNumber: (payment.external_document_number as string | null) ??
      (payment.external_document_id as string),
    docWord: paymentDocumentWord(payment.issued_document_kind as string | null, tenant),
    docUrl: (payment.invoice_url as string | null) ?? "",
    paymentUrl: payment.person_id
      ? `${base}/admin/people/${encodeURIComponent(payment.person_id as string)}`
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
      console.error("[sendPaymentDocumentAdminEmail] failed:", adminEmail, err);
    }
  }

  if (sentTo.length > 0) {
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: PAYMENT_DOCUMENT_ADMIN_EMAIL_SENT,
      entity_type: "payment",
      entity_id: params.paymentId,
      after_state: {
        recipient_emails: sentTo,
        external_document_id: payment.external_document_id,
        external_document_number: payment.external_document_number,
        by_studio: params.byStudio === true,
        ...(failed.length > 0 ? { failed } : {}),
      },
    });
    return { sent: true, to: sentTo };
  }

  await service.from("audit_log").insert({
    tenant_id: params.tenantId,
    action: PAYMENT_DOCUMENT_ADMIN_EMAIL_FAILED,
    entity_type: "payment",
    entity_id: params.paymentId,
    after_state: { failed },
  });
  return { sent: false };
}

export interface AdminDocumentEmailInput {
  language: Language;
  /** Who paid; empty when not known. */
  clientName: string;
  /** What the payment is for (the class, package, booking); empty when not known. */
  what: string;
  amount: string;
  docNumber: string;
  /** The type actually issued (paymentDocumentWord). */
  docWord: DocumentWord;
  /** A public link to the document, when the provider gave one. */
  docUrl: string;
  /** The payment in OpalSwift: the payer's page, or Payments. */
  paymentUrl: string;
  buttonColor: string;
}

/**
 * Pure renderer (covered by tests). Only what the studio can use: no ids, no provider codes,
 * no notes about what we did or did not store.
 */
export function renderAdminDocumentEmail(input: AdminDocumentEmailInput): { subject: string; html: string } {
  const t = copyIn(input.language);
  const k = "payment_document_admin";
  const subject = input.clientName
    ? t(`${k}.subject_client`, { amount: input.amount, client: input.clientName })
    : t(`${k}.subject`, { amount: input.amount });
  const vars = {
    amount: escapeHtml(input.amount),
    client: escapeHtml(input.clientName),
    what: escapeHtml(input.what),
  };
  const intro = paymentIntro(t, vars);
  const number = t(`${k}.number_${input.docWord}`, { number: escapeHtml(input.docNumber) });
  const html = studioEmailHtml({
    language: input.language,
    paragraphs: [intro, number],
    button: { label: t(`${k}.see_payment`), url: input.paymentUrl, color: input.buttonColor },
    after: input.docUrl ? `<p><a href="${escapeHtml(input.docUrl)}">${t(`${k}.open_${input.docWord}`)}</a></p>` : "",
  });
  return { subject, html };
}

/**
 * The look of every short studio email about a payment: paragraphs (already escaped), one
 * button to the payment in OpalSwift, then anything after it.
 */
export function studioEmailHtml(i: {
  language: Language;
  paragraphs: string[];
  button: { label: string; url: string; color: string };
  after?: string;
}): string {
  const color = /^#[0-9a-fA-F]{3,8}$/.test(i.button.color) ? i.button.color : "#76335a";
  return `
    <div dir="${directionOf(i.language)}" lang="${i.language}" style="font-family: Arial, Helvetica, sans-serif; font-size: 15px; line-height: 1.5; color: #1f2937;">
      ${i.paragraphs.map((p) => `<p>${p}</p>`).join("\n      ")}
      <p style="margin: 24px 0;"><a href="${escapeHtml(i.button.url)}" style="background: ${color}; color: #ffffff; text-decoration: none; padding: 12px 20px; border-radius: 8px; display: inline-block; font-weight: bold;">${i.button.label}</a></p>
      ${i.after ?? ""}
    </div>
  `;
}

/** The studio's opening line: who paid, how much, what for (values already escaped). */
export function paymentIntro(t: (key: string, vars?: Record<string, string>) => string, v: { amount: string; client: string; what: string }): string {
  const k = "payment_document_admin";
  if (v.client && v.what) return t(`${k}.intro_client_what`, v);
  if (v.client) return t(`${k}.intro_client`, v);
  if (v.what) return t(`${k}.intro_what`, v);
  return t(`${k}.intro`, v);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
