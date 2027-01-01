import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { z } from "npm:zod@4.6.7";
import { enqueueDocument } from "../enqueue-document.ts";
import {
  RECEIPT_FOUND_IN_PROVIDER,
  type ReceiptBox,
  receiptBox,
  type ReceiptRefusal,
} from "../email-dist/paymentReceipt.js";
import { getsNoReceipts } from "../no-receipts.ts";
import { isImportedPayment } from "../email-dist/importedReceipts.js";
import { RECEIPT_COMMENT } from "./receipt-emails.ts";
import { sendPaymentDocumentAdminEmail } from "./send-payment-document-admin-email.ts";
import { sendPaymentDocumentClientEmail } from "./send-payment-document-client-email.ts";

/**
 * The receipt box on every payment (owner, 24 Dec 2026): Send receipt makes it and sends it by
 * email or WhatsApp; a small quiet link makes it now to send later. What the box may do comes from receiptBox (packages/shared), the same rule
 * the app shows it from. A payment never gets a second receipt: the queue's one-receipt index,
 * the queue's lock and 'unsure' (never retried on its own) see to that.
 */

const email = z.string().trim().toLowerCase().email().max(320);

export const PaymentReceiptRequestSchema = z.discriminatedUnion("action", [
  /** Public: the WhatsApp link's key. Opens that one receipt, nothing else. */
  z.object({ action: z.literal("open"), token: z.string().uuid() }),
  /**
   * Make the receipt. then "email" (the Send receipt button): it is emailed as soon as it's made.
   * then "later" (the small link under it): made now, sent when the studio says.
   */
  z.object({
    action: z.literal("create"),
    payment_id: z.string().uuid(),
    email: email.optional(),
    then: z.enum(["email", "later"]).default("later"),
    /** The comment as the box showed it. Left out: the one saved, else the wording it starts with. */
    comment: RECEIPT_COMMENT.optional(),
  }),
  /** Saves the comment typed for its receipt, before it is made; emptied = the wording it starts with. */
  z.object({ action: z.literal("comment"), payment_id: z.string().uuid(), comment: RECEIPT_COMMENT }),
  /** Send: to the client, to the studio itself ("Email to me"), or both. */
  z.object({
    action: z.literal("send"),
    payment_id: z.string().uuid(),
    email: email.optional(),
    to_client: z.boolean().default(true),
    to_studio: z.boolean().default(false),
  }),
  z.object({ action: z.literal("whatsapp"), payment_id: z.string().uuid() }),
  /** Open receipt: a short-lived link to this payment's receipt file. */
  z.object({ action: z.literal("file"), payment_id: z.string().uuid() }),
  /** Receipts for your accountant: links to the receipt files of these payments. */
  z.object({ action: z.literal("files"), payment_ids: z.array(z.string().uuid()).max(2000) }),
  /** The invoicing service didn't answer in time; the studio looked: found or not. */
  z.object({ action: z.literal("resolve_unsure"), payment_id: z.string().uuid(), found: z.boolean() }),
  /** Receipt settings: "Test email with an old receipt", to the signed-in admin only (receipt-test-email.ts). */
  z.object({ action: z.literal("test_email") }),
]);
export type PaymentReceiptRequest = z.input<typeof PaymentReceiptRequestSchema>;

export type ReceiptResult =
  | {
    ok: true;
    box: ReceiptBox;
    /** The client's address, when it went to the client. */
    sent_to?: string;
    /** The studio's own addresses its copy went to. */
    copy_to?: string[];
    /** The client's went, the studio's own copy didn't. */
    copy_failed?: boolean;
    token?: string; phone?: string | null;
    name?: string | null;
  }
  | { ok: false; reason: ReceiptRefusal; box?: ReceiptBox };

const PAYMENT_COLUMNS =
  "id, tenant_id, person_id, status, charge_type, provider, payment_method, external_document_id, provider_payment_ref, " +
  "external_document_number, invoice_url, document_pdf_path, document_sent_at, document_sent_via, receipt_link_token, " +
  "document_queue(status, document_kind, created_at, last_error)";

interface PaymentRow {
  id: string;
  tenant_id: string;
  person_id: string | null;
  status: string;
  charge_type: string | null;
  provider: string | null;
  payment_method: string | null;
  external_document_id: string | null;
  external_document_number: string | null;
  invoice_url: string | null;
  document_pdf_path: string | null;
  document_sent_at: string | null;
  document_sent_via: string | null;
  receipt_link_token: string | null;
  provider_payment_ref: string | null;
  document_queue: Array<{ status: string; document_kind: string; created_at: string; last_error: string | null }> | null;
}

interface Person {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  /** The studio ticked "No receipts sent, and no sign-in, for this client". */
  noReceipts: boolean;
}

async function loadPayment(service: SupabaseClient, tenantId: string, paymentId: string) {
  const { data, error } = await service
    .from("payments")
    .select(PAYMENT_COLUMNS)
    .eq("id", paymentId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw error;
  return (data as unknown as PaymentRow | null) ?? null;
}

async function loadPerson(service: SupabaseClient, tenantId: string, personId: string | null): Promise<Person | null> {
  if (!personId) return null;
  const { data } = await service
    .from("people")
    .select("id, name, email")
    .eq("id", personId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (!data) return null;
  // The client's WhatsApp number lives in their contact preferences.
  const { data: prefs } = await service
    .from("contact_preferences")
    .select("whatsapp_number")
    .eq("person_id", personId)
    .maybeSingle();
  return {
    id: data.id as string,
    name: (data.name as string | null) ?? null,
    email: (data.email as string | null) ?? null,
    phone: (prefs?.whatsapp_number as string | null | undefined) ?? null,
    noReceipts: await getsNoReceipts(service, personId),
  };
}

async function invoicingProviderOf(service: SupabaseClient, tenantId: string): Promise<string | null> {
  const { data } = await service.from("tenants").select("invoicing_provider").eq("id", tenantId).maybeSingle();
  return (data?.invoicing_provider as string | null) ?? null;
}

/**
 * Saves the email the studio typed on a client who has none. A client who already has an email
 * keeps it: the box only asks when there is none.
 */
async function saveClientEmail(
  service: SupabaseClient,
  tenantId: string,
  person: Person,
  typed: string,
): Promise<{ ok: true; email: string } | { ok: false; reason: ReceiptRefusal }> {
  const own = person.email?.trim();
  if (own) return { ok: true, email: own };
  const { error } = await service
    .from("people")
    .update({ email: typed })
    .eq("id", person.id)
    .eq("tenant_id", tenantId)
    .or("email.is.null,email.eq.");
  if (error) {
    if (error.code === "23505") return { ok: false, reason: "email_in_use" };
    throw error;
  }
  person.email = typed;
  return { ok: true, email: typed };
}

async function audit(
  service: SupabaseClient,
  tenantId: string,
  actorId: string,
  action: string,
  paymentId: string,
  after: Record<string, unknown> = {},
) {
  await service.from("audit_log").insert({
    tenant_id: tenantId,
    action,
    entity_type: "payment",
    entity_id: paymentId,
    actor_id: actorId,
    after_state: after,
  });
}

async function boxNow(service: SupabaseClient, tenantId: string, paymentId: string): Promise<ReceiptBox> {
  const [payment, invoicing] = await Promise.all([
    loadPayment(service, tenantId, paymentId),
    invoicingProviderOf(service, tenantId),
  ]);
  if (!payment) return { state: "hidden" };
  const person = await loadPerson(service, tenantId, payment.person_id);
  return receiptBox(payment, { invoicingProvider: invoicing, clientEmail: person?.email });
}

/** Public: the WhatsApp link. Returns where the receipt is, for that one key only. */
export async function openReceiptLink(
  service: SupabaseClient,
  token: string,
): Promise<{ url: string } | null> {
  const { data } = await service
    .from("payments")
    .select("id, invoice_url, document_pdf_path, external_document_id")
    .eq("receipt_link_token", token)
    .maybeSingle();
  if (!data?.external_document_id) return null;
  if (data.document_pdf_path) {
    const { data: signed } = await service.storage
      .from("legal-documents")
      .createSignedUrl(data.document_pdf_path as string, 60 * 60);
    if (signed?.signedUrl) return { url: signed.signedUrl };
  }
  const url = (data.invoice_url as string | null) ?? "";
  return url ? { url } : null;
}

/**
 * A payment from the studio's old system starts as "Don't send this receipt to the client" (owner, 29
 * Dec 2026). Read again at the press, so a tick made in another window holds. Throws when it can't be
 * read: nothing is sent on a guess. No sheet row any more: nothing says not to.
 */
async function markedNotToSend(service: SupabaseClient, tenantId: string, payment: PaymentRow): Promise<boolean> {
  if (!isImportedPayment(payment)) return false;
  const { data, error } = await service
    .from("imported_income")
    .select("send_to_client")
    .eq("tenant_id", tenantId)
    .eq("payment_id", payment.id)
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return !!data && data.send_to_client !== true;
}

/** A studio admin's press on the receipt box. */
export async function handleStudioReceiptAction(
  service: SupabaseClient,
  ctx: { tenantId: string; actorId: string },
  request: Exclude<PaymentReceiptRequest, { action: "open" | "file" | "files" | "test_email" }>,
): Promise<ReceiptResult> {
  const { tenantId, actorId } = ctx;
  const payment = await loadPayment(service, tenantId, request.payment_id);
  if (!payment) return { ok: false, reason: "not_found" };
  const invoicing = await invoicingProviderOf(service, tenantId);
  const person = await loadPerson(service, tenantId, payment.person_id);
  const box = receiptBox(payment, { invoicingProvider: invoicing, clientEmail: person?.email });

  // Ticked "No receipts sent, and no sign-in": the receipt can be made and opened, never sent.
  const wouldSend = (request.action === "send" && request.to_client !== false) || request.action === "whatsapp" ||
    (request.action === "create" && request.then === "email");
  if (person?.noReceipts && wouldSend) return { ok: false, reason: "no_receipts_for_client", box };
  if (wouldSend && await markedNotToSend(service, tenantId, payment)) return { ok: false, reason: "marked_not_to_send", box };

  if (request.action === "comment") {
    // Once the receipt is made (or being made) it says what it says.
    if (box.state !== "can_create") return { ok: false, reason: "not_possible", box };
    const { error } = await service
      .from("payments")
      .update({ document_comment: request.comment || null })
      .eq("id", payment.id)
      .eq("tenant_id", tenantId);
    if (error) throw error;
    return { ok: true, box };
  }

  if (request.action === "create") {
    if (box.state !== "can_create") return { ok: false, reason: "not_possible", box };
    const emailIt = request.then === "email";
    if (box.needsEmail || emailIt) {
      if (!person) return { ok: false, reason: "no_client", box };
      if (!person.email?.trim()) {
        if (!request.email) return { ok: false, reason: "email_needed", box };
        const saved = await saveClientEmail(service, tenantId, person, request.email);
        if (!saved.ok) return { ok: false, reason: saved.reason, box };
      }
    }
    // The client is emailed now only when asked. The studio's own copy goes as soon as it's made, always.
    // A payment left for later (receipt_later) is now asked for, so the queue takes it.
    await service
      .from("payments")
      .update({
        document_send_after_issue: emailIt,
        document_copy_to_studio: true,
        receipt_later: false,
        ...(request.comment ? { document_comment: request.comment } : {}),
      })
      .eq("id", payment.id)
      .eq("tenant_id", tenantId);
    // One receipt per payment: a second press finds the first one queued and adds nothing.
    await enqueueDocument(service, { tenantId, paymentId: payment.id, documentKind: "sale" });
    await audit(service, tenantId, actorId, "receipt_create_pressed", payment.id, { then: request.then ?? "later" });
    return { ok: true, box: await boxNow(service, tenantId, payment.id) };
  }

  if (request.action === "send") {
    if (box.state !== "made") return { ok: false, reason: "not_possible", box };
    const toClient = request.to_client !== false;
    const toStudio = request.to_studio === true;
    if (!toClient && !toStudio) return { ok: false, reason: "not_possible", box };
    let sentTo: string | undefined;
    if (toClient) {
      if (!person) return { ok: false, reason: "no_client", box };
      if (!person.email?.trim()) {
        if (!request.email) return { ok: false, reason: "email_needed", box };
        const saved = await saveClientEmail(service, tenantId, person, request.email);
        if (!saved.ok) return { ok: false, reason: saved.reason, box };
      }
      const result = await sendPaymentDocumentClientEmail(service, { tenantId, paymentId: payment.id, byStudio: true });
      if (!result.sent) return { ok: false, reason: "not_sent", box };
      sentTo = result.to;
    }
    const copy = toStudio
      ? await sendPaymentDocumentAdminEmail(service, { tenantId, paymentId: payment.id, byStudio: true }).catch((err) => {
        // The client's may have gone already: say the copy didn't, never "press again".
        console.error("[payment-receipt] copy to the studio failed", payment.id, err);
        return { sent: false, to: [] as string[] };
      })
      : null;
    if (copy && !copy.sent && !toClient) return { ok: false, reason: "not_sent", box };
    return {
      ok: true,
      box: await boxNow(service, tenantId, payment.id),
      ...(sentTo ? { sent_to: sentTo } : {}),
      ...(copy?.sent ? { copy_to: copy.to ?? [] } : {}),
      ...(copy && !copy.sent ? { copy_failed: true } : {}),
    };
  }

  if (request.action === "whatsapp") {
    if (box.state !== "made") return { ok: false, reason: "not_possible", box };
    if (!payment.invoice_url && !payment.document_pdf_path) return { ok: false, reason: "no_link", box };
    let token = payment.receipt_link_token;
    if (!token) {
      await service
        .from("payments")
        .update({ receipt_link_token: crypto.randomUUID() })
        .eq("id", payment.id)
        .eq("tenant_id", tenantId)
        .is("receipt_link_token", null);
      const reread = await loadPayment(service, tenantId, payment.id);
      token = reread?.receipt_link_token ?? null;
    }
    if (!token) throw new Error("Could not make the receipt link");
    await service
      .from("payments")
      .update({ document_sent_at: new Date().toISOString(), document_sent_via: "whatsapp" })
      .eq("id", payment.id)
      .eq("tenant_id", tenantId);
    await audit(service, tenantId, actorId, "receipt_whatsapp_opened", payment.id);
    return {
      ok: true,
      box: await boxNow(service, tenantId, payment.id),
      token,
      phone: person?.phone ?? null,
      name: person?.name ?? null,
    };
  }

  // resolve_unsure
  if (box.state !== "unsure") return { ok: false, reason: "not_unsure", box };
  // A receipt that wasn't made goes back to Make receipt. A refund's credit document has no such
  // button, so "try again" asks the queue to make it, once (the studio looked: there is none).
  const notMade = box.refund
    ? { status: "pending", attempts: 0, scheduled_for: new Date().toISOString(), last_error: "The studio looked: it wasn't made" }
    : { status: "dropped", last_error: "The studio looked: it wasn't made" };
  const { data: changed, error } = await service
    .from("document_queue")
    .update(request.found ? { status: "not_issued", last_error: RECEIPT_FOUND_IN_PROVIDER } : notMade)
    .eq("payment_id", payment.id)
    .eq("tenant_id", tenantId)
    .eq("document_kind", box.refund ? "refund" : "sale")
    .eq("status", "unsure")
    .select("id");
  if (error) throw error;
  // Two presses at once: only the one that changed the row records it.
  if (!changed?.length) return { ok: false, reason: "not_unsure", box: await boxNow(service, tenantId, payment.id) };
  await audit(service, tenantId, actorId, "receipt_unsure_resolved", payment.id, { found: request.found });
  return { ok: true, box: await boxNow(service, tenantId, payment.id) };
}
