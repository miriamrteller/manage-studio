import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { sendHtmlEmail } from "../email-client.ts";
import { formatCurrency } from "../email-dist/format.js";
import {
  resolveTenantSender,
  TENANT_SENDER_COLUMNS,
  type TenantSender,
  type TenantSenderInput,
} from "../notification-from.ts";
import { isManualPaymentMethod } from "../email-dist/paymentMethods.js";
import { getsNoReceipts, receiptLanguageChoiceOf } from "../no-receipts.ts";
import { resolveEmailLanguage } from "../resolve-email-language.ts";
import { directionOf, type Language } from "../email-dist/i18n/languages.js";
import { RECEIPT_LANGUAGE_COLUMNS, receiptLanguage } from "../email-dist/receiptLanguage.js";
import { copyIn } from "../email-dist/i18n/copy.js";
import { currencyOf } from "../email-dist/currency.js";
import { DOCUMENT_SETTING_COLUMNS, paymentDocumentWord, type ClientDocumentKind } from "./document-word.ts";

export const PAYMENT_DOCUMENT_CLIENT_EMAIL_SENT = "payment_document_client_email_sent";
export const PAYMENT_DOCUMENT_CLIENT_EMAIL_FAILED = "payment_document_client_email_failed";
export const PAYMENT_DOCUMENT_CLIENT_EMAIL_SKIPPED = "payment_document_client_email_skipped";

/**
 * Payments whose document the APP must email to the client.
 *
 * Card providers email the document themselves (YPay mail:true, Grow, iCount,
 * Invoice4U all send it with the charge). Offline money (cash / bank transfer,
 * provider=manual) is documented standalone, so nobody else tells the client.
 */
export function paymentNeedsClientDocumentEmail(payment: {
  provider: string | null;
  payment_method: string | null;
}): boolean {
  return payment.provider === "manual" && isManualPaymentMethod(payment.payment_method);
}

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

async function auditSkip(
  service: SupabaseClient,
  tenantId: string,
  paymentId: string,
  reason: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  await service.from("audit_log").insert({
    tenant_id: tenantId,
    action: PAYMENT_DOCUMENT_CLIENT_EMAIL_SKIPPED,
    entity_type: "payment",
    entity_id: paymentId,
    after_state: { reason, ...extra },
  });
}

/**
 * Email the client their receipt / invoice-receipt once the provider issued it.
 * Idempotent on the `_sent` audit row; check-missing-documents retries until then.
 */
export async function sendPaymentDocumentClientEmail(
  service: SupabaseClient,
  params: {
    tenantId: string;
    paymentId: string;
    /**
     * The studio pressed "Send receipt" (owner, 24 Dec 2026): send now, even if it went before
     * or the studio made it with the "make it now, send it later" link. Automatic sends leave this off.
     */
    byStudio?: boolean;
  },
): Promise<{ sent: boolean; skipped?: string; to?: string }> {
  if (
    !params.byStudio &&
    await auditExists(service, params.tenantId, PAYMENT_DOCUMENT_CLIENT_EMAIL_SENT, params.paymentId)
  ) {
    return { sent: true };
  }

  const { data: payment, error: paymentError } = await service
    .from("payments")
    .select(
      "id, tenant_id, person_id, total_amount_minor, currency, external_document_id, external_document_number, issued_document_kind, invoice_url, document_pdf_path, payment_method, payment_method_name, provider, paid_at, document_send_after_issue",
    )
    .eq("id", params.paymentId)
    .eq("tenant_id", params.tenantId)
    .maybeSingle();

  if (paymentError) throw paymentError;
  if (!payment?.external_document_id) {
    await auditSkip(service, params.tenantId, params.paymentId, "no_document");
    return { sent: false, skipped: "no_document" };
  }
  // Made with the "send it later" link: it waits for the studio's "Send receipt". Never sent on its own,
  // by the queue or by the missing-documents check.
  if (!params.byStudio && payment.document_send_after_issue === false) {
    return { sent: false, skipped: "studio_sends_it" };
  }

  if (!payment.person_id) {
    await auditSkip(service, params.tenantId, params.paymentId, "no_recipient");
    return { sent: false, skipped: "no_recipient" };
  }

  const { data: person } = await service
    .from("people")
    .select("name, email")
    .eq("id", payment.person_id)
    .maybeSingle();
  // The studio ticked "No receipts sent, and no sign-in, for this client": never sent, pressed or not.
  if (await getsNoReceipts(service, payment.person_id as string)) {
    return { sent: false, skipped: "no_receipts_for_client" };
  }
  const recipientEmail = (person?.email as string | null)?.trim();
  if (!recipientEmail) {
    await auditSkip(service, params.tenantId, params.paymentId, "no_recipient");
    return { sent: false, skipped: "no_recipient" };
  }

  const { data: tenant } = await service
    .from("tenants")
    .select(`name, ${RECEIPT_LANGUAGE_COLUMNS}, ${DOCUMENT_SETTING_COLUMNS}, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", params.tenantId)
    .maybeSingle();

  let sender: TenantSender;
  try {
    sender = resolveTenantSender(tenant as unknown as TenantSenderInput);
  } catch (error) {
    await auditSkip(service, params.tenantId, params.paymentId, "sender_not_configured", {
      message: error instanceof Error ? error.message : String(error),
    });
    return { sent: false, skipped: "sender_not_configured" };
  }

  // The client's own language when we know it, else the receipt's.
  const language = await resolveEmailLanguage(service, {
    tenantId: params.tenantId,
    personId: payment.person_id as string,
    tenantDefault: receiptLanguage(tenant as Record<string, unknown> | null, {
      receipt_language: await receiptLanguageChoiceOf(service, payment.person_id as string),
    }),
  });
  const studioName = (tenant?.name as string | null)?.trim() ?? "";
  const amount = formatCurrency(
    payment.total_amount_minor as number,
    currencyOf(payment.currency),
    language,
  );
  const docNumber =
    (payment.external_document_number as string | null) ?? (payment.external_document_id as string);
  const docUrl = (payment.invoice_url as string | null) ?? "";
  const recipientName = (person?.name as string | null)?.trim() || "";
  // Our own copy of the receipt, when we hold one (Takbull gives no link): attached, so the client
  // has the receipt itself (receipt-copy.ts, owner 26 Dec 2026).
  const attachments: Array<{ filename: string; contentType: string; content: Uint8Array }> = [];
  const pdfPath = payment.document_pdf_path as string | null;
  if (!docUrl && pdfPath) {
    const { data: blob } = await service.storage.from("legal-documents").download(pdfPath);
    if (blob) {
      attachments.push({
        filename: `${docNumber}.pdf`.replace(/[^A-Za-z0-9._-]/g, ""),
        contentType: "application/pdf",
        content: new Uint8Array(await blob.arrayBuffer()),
      });
    }
  }


  const { subject, html } = renderClientDocumentEmail({
    language,
    studioName,
    recipientName,
    amount,
    docNumber,
    docUrl,
    attached: attachments.length > 0,
    paymentMethod: payment.payment_method as string | null,
    paymentMethodName: payment.payment_method_name as string | null,
    documentKind: documentKindOrNull(paymentDocumentWord(payment.issued_document_kind as string | null, tenant)),
  });

  try {
    await sendHtmlEmail({
      to: recipientEmail,
      history: { client: service, tenantId: params.tenantId, loggedAs: "payment_document", personId: payment.person_id as string, variables: { payment_id: params.paymentId } },
      from: sender.from,
      replyTo: sender.replyTo,
      subject,
      html,
      ...(attachments.length ? { attachments } : {}),
    });
  } catch (err) {
    console.error("[sendPaymentDocumentClientEmail] failed:", recipientEmail, err);
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: PAYMENT_DOCUMENT_CLIENT_EMAIL_FAILED,
      entity_type: "payment",
      entity_id: params.paymentId,
      after_state: {
        recipient_email: recipientEmail,
        message: err instanceof Error ? err.message : String(err),
      },
    });
    return { sent: false };
  }

  await service.from("audit_log").insert({
    tenant_id: params.tenantId,
    action: PAYMENT_DOCUMENT_CLIENT_EMAIL_SENT,
    entity_type: "payment",
    entity_id: params.paymentId,
    after_state: {
      recipient_email: recipientEmail,
      external_document_id: payment.external_document_id,
      external_document_number: payment.external_document_number,
      by_studio: params.byStudio === true,
    },
  });
  await service
    .from("payments")
    .update({ document_sent_at: new Date().toISOString(), document_sent_via: "email" })
    .eq("id", params.paymentId)
    .eq("tenant_id", params.tenantId);
  return { sent: true, to: recipientEmail };
}

export interface ClientDocumentEmailInput {
  language: Language;
  studioName: string;
  recipientName: string;
  amount: string;
  docNumber: string;
  docUrl: string;
  /** The receipt's PDF is attached to this email. */
  attached?: boolean;
  paymentMethod: string | null;
  /** 'other': the studio's own way it was paid by ("Zelle"), payments.payment_method_name. */
  paymentMethodName?: string | null;
  /**
   * What the provider issued, when we know it (paymentDocumentWord). Only affects wording;
   * null = a neutral "document" label. Never inferred from the studio's business status.
   */
  documentKind: ClientDocumentKind | null;
}

export { clientDocumentKind, type ClientDocumentKind } from "./document-word.ts";

function documentKindOrNull(word: string): ClientDocumentKind | null {
  return word === "receipt" || word === "invoice_receipt" ? word : null;
}

/** Pure renderer (covered by tests). Plain HTML — no React shell needed for a receipt note. */
export function renderClientDocumentEmail(input: ClientDocumentEmailInput): { subject: string; html: string } {
  const t = copyIn(input.language);
  const kind = input.documentKind ?? "document";
  const docLabel = t(`payment_document.doc_${kind}`);
  const ownName = input.paymentMethodName?.trim();
  // 'other' reads "by Zelle"; without its name the line simply leaves the method out.
  const method = isManualPaymentMethod(input.paymentMethod) && (input.paymentMethod !== "other" || ownName)
    ? t(`payment_document.method_${input.paymentMethod}`, { name: escapeHtml(ownName ?? "") })
    : "";
  const amount = escapeHtml(input.amount);
  const greeting = input.recipientName
    ? t("payment_document.greeting_named", { name: escapeHtml(input.recipientName) })
    : t("payment_document.greeting");
  const intro = method ? t("payment_document.intro_method", { amount, method }) : t("payment_document.intro", { amount });
  // Some languages agree the line with the document (Hebrew: קבלה is feminine, מסמך masculine), so one line per kind.
  const docLine = t(`payment_document.doc_line_${kind}`, { doc: docLabel, number: escapeHtml(input.docNumber) });
  const linkText = t(`payment_document.open_${kind}`);
  const noLink = t("payment_document.no_link");
  const subject = [input.studioName, `${docLabel} ${input.docNumber}`].filter(Boolean).join(": ");

  const html = `
    <div dir="${directionOf(input.language)}" lang="${input.language}" style="font-family: Arial, Helvetica, sans-serif; font-size: 15px; line-height: 1.5; color: #1f2937;">
      <p>${greeting}</p>
      <p>${intro}</p>
      <p>${docLine}</p>
      ${
        input.docUrl
          ? `<p><a href="${escapeHtml(input.docUrl)}">${linkText}</a></p>`
          : `<p>${input.attached ? t("payment_document.attached") : noLink}</p>`
      }
      <p>${escapeHtml(input.studioName)}</p>
    </div>
  `;
  return { subject, html };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
