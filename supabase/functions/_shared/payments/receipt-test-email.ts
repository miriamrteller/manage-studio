import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { sendHtmlEmail } from "../email-client.ts";
import { formatCurrency } from "../email-dist/format.js";
import { currencyOf } from "../email-dist/currency.js";
import { copyIn } from "../email-dist/i18n/copy.js";
import { languageOf } from "../email-dist/i18n/languages.js";
import { RECEIPT_LANGUAGE_COLUMNS, receiptLanguage } from "../email-dist/receiptLanguage.js";
import { resolveTenantSender, TENANT_SENDER_COLUMNS, type TenantSenderInput } from "../notification-from.ts";
import { DOCUMENT_SETTING_COLUMNS, paymentDocumentWord } from "./document-word.ts";
import { renderClientDocumentEmail } from "./send-payment-document-client-email.ts";

export const RECEIPT_TEST_EMAIL = "receipt_test_email";
const STUDIO_DAILY_LIMIT = 20;

export type ReceiptTestResult =
  | { ok: true; to: string; old_receipt: string | null }
  | { ok: false; reason: "no_email" | "daily_limit" | "sender_not_configured" | "failed" };

function startOfUtcDay(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

/**
 * "Test email with an old receipt" in Finance › Receipt settings (owner, 29 Dec 2026: "it should
 * clearly say what it is doing ... 'test email with old receipt'"). The receipt email as clients
 * get it, built from the studio's newest receipt, and sent ONLY to the signed-in admin. It only
 * reads: no receipt is made, the invoicing service is never asked, and the payment, its receipt
 * and its "sent" mark stay as they are. With no receipt yet, sample details, said plainly. One
 * audit row per test; at most 20 a studio a day.
 */
export async function sendReceiptTestEmail(
  service: SupabaseClient,
  params: { tenantId: string; to: string | null | undefined },
): Promise<ReceiptTestResult> {
  const to = params.to?.trim();
  if (!to) return { ok: false, reason: "no_email" };

  const { count } = await service
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", params.tenantId)
    .eq("action", RECEIPT_TEST_EMAIL)
    .gte("created_at", startOfUtcDay(new Date()));
  if ((count ?? 0) >= STUDIO_DAILY_LIMIT) return { ok: false, reason: "daily_limit" };

  const { data: tenant } = await service
    .from("tenants")
    .select(`name, language_default, ${RECEIPT_LANGUAGE_COLUMNS}, currency, ${DOCUMENT_SETTING_COLUMNS}, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", params.tenantId)
    .maybeSingle();
  let sender;
  try {
    sender = resolveTenantSender(tenant as unknown as TenantSenderInput);
  } catch {
    return { ok: false, reason: "sender_not_configured" };
  }
  const language = receiptLanguage(tenant as { country?: string | null } | null);
  // "This is a test" is for the studio, in its own language.
  const t = copyIn(languageOf(tenant?.language_default as string | null, "he"));
  const studioName = ((tenant?.name as string | null) ?? "").trim();

  // Read only: the newest receipt made for a payment (never a refund's).
  const { data: old } = await service
    .from("payments")
    .select("person_id, total_amount_minor, currency, external_document_id, external_document_number, issued_document_kind, invoice_url, payment_method")
    .eq("tenant_id", params.tenantId)
    .not("external_document_id", "is", null)
    .neq("charge_type", "refund")
    .order("paid_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let name = "";
  if (old?.person_id) {
    const { data: person } = await service.from("people").select("name").eq("tenant_id", params.tenantId).eq("id", old.person_id)
      .maybeSingle();
    name = ((person?.name as string | null) ?? "").trim();
  }
  const number = old ? String(old.external_document_number ?? old.external_document_id) : null;
  const kind = old ? paymentDocumentWord(old.issued_document_kind as string | null, tenant) : "receipt";
  const email = renderClientDocumentEmail({
    language,
    studioName,
    recipientName: name,
    amount: formatCurrency(old ? (old.total_amount_minor as number) : 45000, currencyOf((old?.currency ?? tenant?.currency) as string), language),
    docNumber: number ?? "0000",
    docUrl: (old?.invoice_url as string | null) ?? "",
    paymentMethod: old ? (old.payment_method as string | null) : "bank_transfer",
    documentKind: kind === "receipt" || kind === "invoice_receipt" ? kind : null,
  });
  const note = old ? t("payment_document.test_old", { number: number ?? "" }) : t("payment_document.test_sample");
  const banner =
    `<p style="font-family: Arial, Helvetica, sans-serif; background: #fef3c7; border: 1px solid #f59e0b; padding: 8px 12px; border-radius: 6px;">${note}</p>`;

  try {
    await sendHtmlEmail({
      to,
      from: sender.from,
      replyTo: sender.replyTo,
      subject: t("payment_document.test_subject", { subject: email.subject }),
      html: banner + email.html,
    });
  } catch (err) {
    console.error("[sendReceiptTestEmail] failed", err instanceof Error ? err.message : String(err));
    return { ok: false, reason: "failed" };
  }
  await service.from("audit_log").insert({
    tenant_id: params.tenantId,
    action: RECEIPT_TEST_EMAIL,
    entity_type: "tenant",
    entity_id: params.tenantId,
    after_state: { old_receipt: number },
  });
  return { ok: true, to, old_receipt: number };
}
