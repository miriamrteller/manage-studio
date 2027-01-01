import { handleOptions, internalError, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { resolveCheckoutSession } from "../_shared/checkout-session.ts";
import { loadJobPaymentRequestByToken } from "../_shared/jobs/load-request.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { formatCurrency } from "../_shared/email-dist/format.js";
import { announcementAlreadySent, sendLoggedAnnouncementOnce } from "../_shared/logged-announcement.ts";
import { TENANT_SENDER_COLUMNS } from "../_shared/notification-from.ts";
import { tenantBaseUrl } from "../_shared/tenant-url.ts";
import { decodeProof, detectProofImageType, PROOF_EXTENSION } from "../_shared/photo-shop/payment-proof.ts";
import { payDirectHow, studioPayDirect } from "../_shared/photo-shop/pay-direct.ts";
import {
  isOwnWayMethod,
  isPayDirectMethod,
  methodAsksForProof,
  type PayDirect,
  type PayDirectMethod,
} from "../_shared/email-dist/paymentMethods.js";
import { buildStudioPaymentProofEmail } from "../_shared/pay-direct/email-copy.ts";
import { enrolThanksSent, thankClientForEnrolment, thankClientForProof } from "../_shared/client-thanks/send.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { logServerUpload } from "../_shared/upload-log.ts";
import { isCollectable } from "../_shared/email-dist/jobPaymentRequestState.js";
import { languageOf } from "../_shared/email-dist/i18n/languages.js";
import {
  isKnownSender,
  parseInboundAddress,
  pickScreenshot,
  plainAddress,
} from "../_shared/email-dist/emailReplies.js";
import { resolveEnrolmentNotificationRecipient } from "../_shared/enrolment-recipient.ts";
import { relayToStudio, type RelayPayload } from "../_shared/email-reply/relay.ts";
import { handleReceiptCopyEmail } from "../_shared/payments/receipt-copy.ts";
import type { EmailAttachment } from "../_shared/email-client.ts";

/**
 * Pay the studio directly, from any payment page (owner, 23 Nov 2026: "it should be everywhere").
 *
 * The studio's ways (Bit, bank transfer, cash, cheque: Settings > Online payments,
 * tenant_pay_ways) are shown on:
 *   - /pay/:token: shop orders, class cards, deposits and balances.   { token }
 *   - the enrolment pay step (classes, bookings) when paying at the studio.
 *     { enrolment: { offering_id, engagement_id, enrolment_token? } }   (same check as create-checkout)
 *
 * Actions:
 *   get    → { ways, amountMinor, currency, payable, chosen, proofSentAt }
 *   method → the client picked a way (cash / cheque just confirm).          { method }
 *   (get with Bit / bank transfer on offer starts the 1/3/7-day screenshot reminders:
 *    _shared/pay-direct/reminders.ts, run by expire-scheduling-holds)
 *   proof  → the payment screenshot (PNG, JPEG or WebP, up to 5 MB, base64). { image, method? }
 *            Saved in the private bucket payment-proofs; the studio is emailed.
 *   email_in → from the email worker only (Bearer CRM_INGEST_SECRET), owner 24 Dec 2026:
 *            a reply to a payment email (reply-<token>@) is passed on to the studio's inbox and
 *            its screenshot saved on that payment, marked "By email"; a screenshot the studio
 *            forwarded to payments-<studio>@ waits in Finance › Payments for the studio to pick
 *            whose it is. Never marks anything paid. Rules: packages/shared/src/emailReplies.ts.
 *
 * Thank-you emails to the client (owner, 16 Dec 2026; _shared/client-thanks):
 *   - enrolment, first way picked or screenshot sent → "Thank you, how to complete the enrolment" (once).
 *   - screenshot sent → "Thank you, we've got your payment screenshot" (once per screenshot;
 *     not when the enrolment thank-you just said so).
 *
 * Asked for, never required: nothing here holds, blocks or cancels a payment, an order or a
 * place. The studio still records the payment as before.
 */
const BUCKET = "payment-proofs";

type Subject = {
  tenantId: string;
  personId: string | null;
  payable: boolean;
  amountMinor: number;
  currency: string;
  what: string;
  /** /pay link for a studio shop order: paying the studio directly keeps the order. */
  shopOrderId: string | null;
  key: { payment_request_id: string } | { engagement_id: string };
};

async function resolveSubject(req: Request, service: SupabaseClient, body: Record<string, unknown>):
  Promise<Subject | { error: string; status: number }> {
  if (typeof body.token === "string" && body.token.length >= 16 && body.token.length <= 128) {
    const request = await loadJobPaymentRequestByToken(service, body.token);
    if (!request) return { error: "not_found", status: 404 };
    const { data: engagement } = await service
      .from("engagements").select("person_id, status").eq("id", request.engagement_id).maybeSingle();
    const cancelled = engagement?.status === "cancelled" || engagement?.status === "withdrawn";
    const { data: link } = await service
      .from("job_payment_requests").select("shop_order_id").eq("id", request.id).maybeSingle();
    return {
      tenantId: request.tenant_id,
      personId: (engagement?.person_id as string | undefined) ?? null,
      payable: isCollectable(request.status) && !cancelled,
      amountMinor: request.amount_minor,
      currency: request.currency,
      what: request.label,
      shopOrderId: (link?.shop_order_id as string | null | undefined) ?? null,
      key: { payment_request_id: request.id },
    };
  }
  const e = body.enrolment as Record<string, unknown> | undefined;
  if (e && typeof e.offering_id === "string" && typeof e.engagement_id === "string") {
    const resolved = await resolveCheckoutSession(req, {
      offering_id: e.offering_id,
      engagement_id: e.engagement_id,
      ...(typeof e.enrolment_token === "string" ? { enrolment_token: e.enrolment_token } : {}),
    });
    if (!resolved.ok) return { error: "not_found", status: resolved.status === 401 ? 401 : 404 };
    const { session } = resolved;
    const { data: offering } = await service.from("offerings").select("name").eq("id", session.offering.id).maybeSingle();
    return {
      tenantId: session.tenantId,
      personId: session.engagement.person_id,
      payable: session.engagement.status === "pending_payment",
      amountMinor: session.totalMinor,
      currency: session.currency,
      what: (offering?.name as string | undefined) ?? "",
      shopOrderId: null,
      key: { engagement_id: session.engagement.id },
    };
  }
  return { error: "bad_request", status: 400 };
}

async function loadRow(service: SupabaseClient, s: Subject) {
  const [column, value] = Object.entries(s.key)[0] as [string, string];
  const { data } = await service
    .from("client_payment_proofs")
    .select("id, pay_method, proof_path, proof_sent_at, proof_requested")
    .eq(column, value)
    .maybeSingle();
  return data as {
    id: string;
    pay_method: string | null;
    proof_path: string | null;
    proof_sent_at: string | null;
    proof_requested: boolean;
  } | null;
}

/**
 * A studio shop order paid by card is released after 48 hours unpaid (release_stale_shop_orders).
 * Once the client says they pay the studio directly, it waits for the studio instead, like an
 * order sent in to "pay the studio directly" (owner rule: nothing blocks payment).
 */
async function keepShopOrder(service: SupabaseClient, s: Subject) {
  if (!s.shopOrderId) return;
  const { error } = await service
    .from("shop_orders")
    .update({ pay_by_cash: true })
    .eq("id", s.shopOrderId)
    .eq("status", "awaiting_payment");
  if (error) console.error("[client-pay-direct] keep shop order failed", error.message);
}

async function saveRow(service: SupabaseClient, s: Subject, values: Record<string, unknown>) {
  const existing = await loadRow(service, s);
  if (existing) {
    const { error } = await service.from("client_payment_proofs").update(values).eq("id", existing.id);
    return { id: existing.id, previous: existing, error };
  }
  const { data, error } = await service
    .from("client_payment_proofs")
    .insert({ tenant_id: s.tenantId, ...s.key, ...values })
    .select("id")
    .single();
  return { id: (data?.id as string | undefined) ?? "", previous: null, error };
}

async function notifyStudio(
  service: SupabaseClient,
  s: Subject,
  proofId: string,
  sentAt: string,
  method: PayDirectMethod | null,
  pay: PayDirect | null,
) {
  const key = `payment_proof:${proofId}:${sentAt}`;
  if (await announcementAlreadySent(service, s.tenantId, key)) return;
  const { data: tenantRow } = await service
    .from("tenants")
    .select(`id, name, language_default, primary_color, accent_color, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", s.tenantId)
    .maybeSingle();
  if (!tenantRow) return;
  const tenant = tenantRow as unknown as Record<string, unknown>;
  const to = String(tenant.contact_email ?? "").trim();
  if (!to) return;
  const language = languageOf(tenant.language_default, "he");
  const { data: person } = s.personId
    ? await service.from("people").select("name").eq("id", s.personId).maybeSingle()
    : { data: null };
  const email = buildStudioPaymentProofEmail({
    language,
    clientName: (person?.name as string | undefined) ?? "—",
    what: s.what || "—",
    totalFormatted: formatCurrency(s.amountMinor, s.currency, language),
    payHow: method ? payDirectHow(language, [method], pay?.ways) : "",
    proofsUrl: `${tenantBaseUrl(tenant as unknown as { subdomain: string; custom_domain?: string | null })}/admin/finance/payments`,
  });
  await sendLoggedAnnouncementOnce(service, {
    tenant,
    tenantId: s.tenantId,
    to,
    personId: null,
    key,
    templateName: "payment_proof",
    ...email,
    variables: { payment_proof_id: proofId },
  });
}

/**
 * Thank the client for the screenshot. An enrolment that hasn't had its "thank you for
 * enrolling" yet gets that one instead, saying the screenshot came too (one email, not two).
 */
async function thankClient(
  service: SupabaseClient,
  s: Subject,
  proofId: string,
  sentAt: string,
  method: PayDirectMethod | null,
) {
  if ("engagement_id" in s.key && !(await enrolThanksSent(service, s.tenantId, s.key.engagement_id))) {
    const sent = await thankClientForEnrolment(service, {
      tenantId: s.tenantId,
      engagementId: s.key.engagement_id,
      method,
      proofSent: true,
      amountMinor: s.amountMinor,
      currency: s.currency,
    });
    if (sent) return;
  }
  if (!s.personId) return;
  await thankClientForProof(service, {
    tenantId: s.tenantId,
    personId: s.personId,
    key: `payment_proof:${proofId}:${sentAt}:client`,
    what: () => s.what,
    amountMinor: s.amountMinor,
    currency: s.currency,
    variables: { payment_proof_id: proofId },
  });
}

// ---------------------------------------------------------------------------------------------
// Screenshots that arrive by email (action "email_in", from workers/lead-email-ingest).

interface InboundBody {
  to: string;
  message: { messageId: string; fromName: string | null; fromEmail: string; subject: string; text: string };
  files: Array<{ filename: string; contentType: string; base64: string }>;
  dropped: string[];
}

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

function readInbound(body: Record<string, unknown>): InboundBody | null {
  const m = body.message as Record<string, unknown> | undefined;
  if (!m || typeof body.to !== "string") return null;
  const fromEmail = plainAddress(str(m.fromEmail, 320));
  if (!fromEmail.includes("@")) return null;
  const files = Array.isArray(body.files) ? body.files.slice(0, 20) : [];
  return {
    to: body.to,
    message: {
      messageId: str(m.messageId, 500) || `no-message-id:${fromEmail}:${Date.now()}`,
      fromName: str(m.fromName, 200) || null,
      fromEmail,
      subject: str(m.subject, 500),
      text: str(m.text, 100_000),
    },
    files: files.map((f) => {
      const o = (f ?? {}) as Record<string, unknown>;
      return { filename: str(o.filename, 200) || "file", contentType: str(o.contentType, 200) || "application/octet-stream", base64: str(o.base64, 40_000_000) };
    }),
    dropped: Array.isArray(body.dropped) ? body.dropped.slice(0, 20).map((d) => str(d, 200)) : [],
  };
}

function base64ToBytes(b64: string): Uint8Array | null {
  try {
    const bin = atob(b64.replace(/\s+/g, ""));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** The payment a reply address names, as a Subject; null when it is gone. */
async function subjectForReply(
  service: SupabaseClient,
  row: { tenant_id: string; payment_request_id: string | null; engagement_id: string | null },
): Promise<Subject | null> {
  if (row.payment_request_id) {
    const { data: request } = await service
      .from("job_payment_requests")
      .select("id, engagement_id, label, amount_minor, currency, status, shop_order_id")
      .eq("id", row.payment_request_id)
      .maybeSingle();
    if (!request) return null;
    const { data: engagement } = await service
      .from("engagements").select("person_id, status").eq("id", request.engagement_id as string).maybeSingle();
    const cancelled = engagement?.status === "cancelled" || engagement?.status === "withdrawn";
    return {
      tenantId: row.tenant_id,
      personId: (engagement?.person_id as string | undefined) ?? null,
      payable: isCollectable(request.status as string) && !cancelled,
      amountMinor: request.amount_minor as number,
      currency: request.currency as string,
      what: (request.label as string) ?? "",
      shopOrderId: (request.shop_order_id as string | null) ?? null,
      key: { payment_request_id: request.id as string },
    };
  }
  if (row.engagement_id) {
    const { data: engagement } = await service
      .from("engagements").select("id, person_id, offering_id, status").eq("id", row.engagement_id).maybeSingle();
    if (!engagement) return null;
    const { data: offering } = await service.from("offerings").select("name").eq("id", engagement.offering_id as string).maybeSingle();
    return {
      tenantId: row.tenant_id,
      personId: (engagement.person_id as string | null) ?? null,
      payable: engagement.status === "pending_payment",
      // The enrolment's price needs its checkout; the studio sees it on the confirm page.
      amountMinor: 0,
      currency: "",
      what: (offering?.name as string | undefined) ?? "",
      shopOrderId: null,
      key: { engagement_id: engagement.id as string },
    };
  }
  return null;
}

/** Saves the picture on the payment, like an upload but marked "By email". Returns the note, or null. */
async function saveEmailedProof(
  service: SupabaseClient,
  s: Subject,
  file: EmailAttachment,
  fromEmail: string,
): Promise<Extract<RelayPayload["note"], { kind: "saved" }> | null> {
  const type = detectProofImageType(file.content);
  if (!type) return null;
  const recipient = s.personId ? await resolveEnrolmentNotificationRecipient(service, s.tenantId, s.personId) : null;
  const { data: person } = s.personId
    ? await service.from("people").select("name, email").eq("id", s.personId).maybeSingle()
    : { data: null };
  const otherAddress = !isKnownSender(fromEmail, [recipient?.email, person?.email as string | undefined]);
  const folder = Object.values(s.key)[0];
  const path = `${s.tenantId}/${folder}/${crypto.randomUUID()}.${PROOF_EXTENSION[type]}`;
  const { error: upError } = await service.storage.from(BUCKET).upload(path, file.content, { contentType: type, upsert: false });
  if (upError) {
    console.error("[client-pay-direct] emailed screenshot upload failed", upError.message);
    return null;
  }
  const sentAt = new Date().toISOString();
  const saved = await saveRow(service, s, {
    proof_path: path,
    proof_sent_at: sentAt,
    proof_requested: true,
    proof_source: "email",
    proof_from_other_address: otherAddress,
  });
  if (saved.error) {
    await service.storage.from(BUCKET).remove([path]);
    return null;
  }
  const old = saved.previous?.proof_path;
  if (old) await service.storage.from(BUCKET).remove([old]).catch(() => undefined);
  await keepShopOrder(service, s);
  // Same thank-you as an upload; the studio's notice is the passed-on email itself.
  await thankClient(service, s, saved.id, sentAt, null);

  const { data: tenant } = await service.from("tenants").select("subdomain, custom_domain, language_default").eq("id", s.tenantId).maybeSingle();
  const language = languageOf(tenant?.language_default, "he");
  const base = tenant ? tenantBaseUrl(tenant as unknown as { subdomain: string; custom_domain?: string | null }) : "";
  return {
    kind: "saved",
    clientName: (person?.name as string | undefined) ?? recipient?.name ?? fromEmail,
    what: s.what,
    amount: s.amountMinor ? formatCurrency(s.amountMinor, s.currency, language) : "",
    otherAddress,
    // An enrolment confirms on its own page; everything else from Finance › Payments.
    confirmUrl: "engagement_id" in s.key ? `${base}/enrol/pay/${s.key.engagement_id}` : `${base}/admin/finance/payments`,
  };
}

async function handleEmailIn(service: SupabaseClient, body: Record<string, unknown>): Promise<Response> {
  const inbound = readInbound(body);
  const address = inbound ? parseInboundAddress(inbound.to) : null;
  if (!inbound || !address) return jsonResponse({ unknown: true });

  const files: EmailAttachment[] = [];
  for (const f of inbound.files) {
    const bytes = base64ToBytes(f.base64);
    if (bytes) files.push({ filename: f.filename, contentType: f.contentType, content: bytes });
  }
  // receipts-<token>@: the invoicing service's copy of a receipt (owner, 26 Dec 2026).
  if (address.kind === "receipts") {
    const r = await handleReceiptCopyEmail(service, address.token, {
      messageId: inbound.message.messageId,
      fromEmail: inbound.message.fromEmail,
      fromName: inbound.message.fromName,
      subject: inbound.message.subject,
      text: inbound.message.text,
      files,
      dropped: inbound.dropped,
    });
    if (r.result === "unknown") return jsonResponse({ unknown: true });
    if (r.result === "failed") return jsonResponse({ error: "receipt_copy_failed" }, 503);
    return jsonResponse({ ok: true, ...r });
  }

  const pick = pickScreenshot(files.map((f) => ({ filename: f.filename, contentType: f.contentType, size: f.content.length })));
  const payload: RelayPayload = {
    fromEmail: inbound.message.fromEmail,
    fromName: inbound.message.fromName,
    subject: inbound.message.subject,
    text: inbound.message.text,
    note: null,
    dropped: inbound.dropped,
  };

  if (address.kind === "reply") {
    const { data: row } = await service
      .from("email_reply_addresses")
      .select("tenant_id, payment_request_id, engagement_id")
      .eq("token", address.token)
      .maybeSingle();
    if (!row) return jsonResponse({ unknown: true });
    const subject = await subjectForReply(service, row as { tenant_id: string; payment_request_id: string | null; engagement_id: string | null });
    if (subject?.payable && pick >= 0) {
      let failure: string | null = null;
      payload.note = await saveEmailedProof(service, subject, files[pick], inbound.message.fromEmail).catch((e) => {
        console.error("[client-pay-direct] emailed screenshot failed", String(e));
        failure = e instanceof Error ? e.message : String(e);
        return null;
      });
      await logServerUpload(service, {
        tenantId: subject.tenantId,
        kind: "payment_screenshot",
        target: "email_reply",
        errorCode: payload.note ? null : "not_saved",
        lastStep: payload.note ? "finished" : "save",
        errorMessage: failure,
        fileType: files[pick].contentType,
        base64Length: Math.ceil((files[pick].content.length * 4) / 3),
      });
    }
    const relayed = await relayToStudio(service, row.tenant_id as string, inbound.message.messageId, payload, files);
    // Not sent and not kept: an error, so the sender's server sends it again later.
    if (relayed === "failed") return jsonResponse({ error: "relay_failed" }, 503);
    return jsonResponse({ ok: true, saved: Boolean(payload.note), relayed });
  }

  // payments-<studio>@: the studio forwards a screenshot to itself.
  const { data: tenant } = await service
    .from("tenants")
    .select("id, subdomain, custom_domain, contact_email")
    .eq("subdomain", address.subdomain)
    .maybeSingle();
  if (!tenant) return jsonResponse({ unknown: true });
  const { data: admins } = await service
    .from("user_profiles")
    .select("email, role")
    .eq("tenant_id", tenant.id as string);
  const studioAddresses = [
    tenant.contact_email as string,
    ...((admins ?? []) as Array<{ email: string | null; role: string[] | null }>)
      .filter((a) => (a.role ?? []).includes("tenant_admin"))
      .map((a) => a.email),
  ];
  const fromStudio = isKnownSender(inbound.message.fromEmail, studioAddresses);
  if (fromStudio && pick >= 0) {
    const file = files[pick];
    const type = detectProofImageType(file.content);
    if (type) {
      const path = `${tenant.id}/unmatched/${crypto.randomUUID()}.${PROOF_EXTENSION[type]}`;
      const { error: upError } = await service.storage.from(BUCKET).upload(path, file.content, { contentType: type, upsert: false });
      if (!upError) {
        const { error } = await service.from("payment_screenshots_to_match").insert({
          tenant_id: tenant.id,
          proof_path: path,
          from_email: inbound.message.fromEmail,
          subject: inbound.message.subject || null,
          excerpt: inbound.message.text.slice(0, 500) || null,
        });
        const record = {
          tenantId: tenant.id as string,
          kind: "payment_screenshot" as const,
          target: "studio_forward",
          fileType: type,
          base64Length: Math.ceil((file.content.length * 4) / 3),
        };
        if (!error) {
          await logServerUpload(service, { ...record, errorCode: null, lastStep: "finished" });
          return jsonResponse({ ok: true, saved: true, relayed: false });
        }
        await service.storage.from(BUCKET).remove([path]);
        await logServerUpload(service, { ...record, errorCode: "not_saved", lastStep: "save", errorMessage: error.message });
      } else {
        await logServerUpload(service, {
          tenantId: tenant.id as string,
          kind: "payment_screenshot",
          target: "studio_forward",
          errorCode: "not_saved",
          lastStep: "store",
          errorMessage: upError.message,
          fileType: type,
        });
      }
      console.error("[client-pay-direct] forwarded screenshot not saved", upError?.message ?? "insert failed");
    }
  }
  // Not from the studio, or no picture in it: the studio still gets it, nothing is saved.
  const relayed = await relayToStudio(service, tenant.id as string, inbound.message.messageId, payload, files);
  if (relayed === "failed") return jsonResponse({ error: "relay_failed" }, 503);
  return jsonResponse({ ok: true, saved: false, relayed });
}

Deno.serve(withMonitoring("client-pay-direct", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "bad_request" }, 400);
  }
  const action = body.action ?? "get";
  if (action === "email_in") {
    // Machine to machine: only the email worker holds this key.
    const secret = Deno.env.get("CRM_INGEST_SECRET");
    if (!secret || req.headers.get("Authorization") !== `Bearer ${secret}`) {
      return jsonResponse({ error: "unauthorized" }, 401);
    }
    try {
      return await handleEmailIn(createServiceClient(), body);
    } catch (error) {
      console.error("[client-pay-direct] email_in", error);
      return internalError("client-pay-direct", error);
    }
  }
  if (action !== "get" && action !== "method" && action !== "proof") return jsonResponse({ error: "bad_request" }, 400);

  try {
    const service = createServiceClient();
    const subject = await resolveSubject(req, service, body);
    if ("error" in subject) return jsonResponse({ error: subject.error }, subject.status);

    if (action === "get") {
      const [pay, row] = await Promise.all([studioPayDirect(service, subject.tenantId), loadRow(service, subject)]);
      // Bit / bank transfer on offer: a screenshot is asked for, and reminders follow at
      // 1, 3 and 7 days from now (owner, 23 Nov 2026). Not again once cash / cheque was picked.
      const asks = (pay?.ways ?? []).some((w) => methodAsksForProof(w.method, pay?.ways));
      if (subject.payable && asks && !row) {
        await saveRow(service, subject, { proof_requested: true }).catch(() => undefined);
      }
      return jsonResponse({
        ways: pay?.ways ?? [],
        amountMinor: subject.amountMinor,
        currency: subject.currency,
        payable: subject.payable,
        chosen: isPayDirectMethod(row?.pay_method) ? row!.pay_method : null,
        proofSentAt: row?.proof_sent_at ?? null,
      });
    }

    // Upload log: every payment screenshot a client sends, and why one didn't go in.
    const found: Subject = subject;
    const image = body.image;
    const logProof = (errorCode: string | null, lastStep: string, extra: { errorMessage?: string; fileType?: string } = {}) =>
      action === "proof"
        ? logServerUpload(service, {
          tenantId: found.tenantId,
          kind: "payment_screenshot",
          target: found.shopOrderId ? "shop_order" : "payment_request_id" in found.key ? "payment_request" : "enrolment",
          errorCode,
          lastStep,
          base64Length: typeof image === "string" ? image.length : null,
          userAgent: req.headers.get("user-agent"),
          ...extra,
        })
        : Promise.resolve();

    if (!subject.payable) {
      await logProof("already_paid", "check");
      return jsonResponse({ error: "already_paid" }, 409);
    }

    // The studio's ways now: an own way must still be on offer, and its tick decides the screenshot.
    const pay = await studioPayDirect(service, subject.tenantId);
    const offered = (m: unknown): m is PayDirectMethod =>
      isPayDirectMethod(m) && (!isOwnWayMethod(m) || Boolean(pay?.ways.some((w) => w.method === m)));

    if (action === "method") {
      if (!offered(body.method)) return jsonResponse({ error: "bad_request" }, 400);
      // Bit / bank transfer keep asking for the screenshot; cash / cheque stop the reminders.
      const saved = await saveRow(service, subject, {
        pay_method: body.method,
        proof_requested: methodAsksForProof(body.method, pay?.ways),
      });
      if (saved.error) return jsonResponse({ error: "server_error" }, 500);
      await keepShopOrder(service, subject);
      if ("engagement_id" in subject.key) {
        await thankClientForEnrolment(service, {
          tenantId: subject.tenantId,
          engagementId: subject.key.engagement_id,
          method: body.method,
          proofSent: false,
          amountMinor: subject.amountMinor,
          currency: subject.currency,
        });
      }
      return jsonResponse({ ok: true });
    }

    // action === "proof"
    const bytes = decodeProof(body.image);
    if (!bytes) {
      await logProof("proof_too_big", "file_read");
      return jsonResponse({ error: "proof_too_big" }, 413);
    }
    const type = detectProofImageType(bytes);
    if (!type) {
      await logProof("proof_not_image", "file_read");
      return jsonResponse({ error: "proof_not_image" }, 422);
    }
    const method = offered(body.method) && methodAsksForProof(body.method, pay?.ways) ? body.method : null;
    const folder = Object.values(subject.key)[0];
    const path = `${subject.tenantId}/${folder}/${crypto.randomUUID()}.${PROOF_EXTENSION[type]}`;
    const { error: upError } = await service.storage.from(BUCKET).upload(path, bytes, { contentType: type, upsert: false });
    if (upError) {
      console.error("[client-pay-direct] upload failed", upError.message);
      await logProof("server_error", "store", { errorMessage: upError.message, fileType: type });
      return jsonResponse({ error: "server_error" }, 500);
    }
    const sentAt = new Date().toISOString();
    const saved = await saveRow(service, subject, {
      proof_path: path,
      proof_sent_at: sentAt,
      proof_requested: true,
      ...(method ? { pay_method: method } : {}),
    });
    if (saved.error) {
      await service.storage.from(BUCKET).remove([path]);
      await logProof("server_error", "save", { errorMessage: saved.error.message, fileType: type });
      return jsonResponse({ error: "server_error" }, 500);
    }
    // A new screenshot replaces the old one.
    const old = saved.previous?.proof_path;
    if (old) await service.storage.from(BUCKET).remove([old]).catch(() => undefined);
    await logProof(null, "finished", { fileType: type });
    await keepShopOrder(service, subject);
    await notifyStudio(service, subject, saved.id, sentAt, method, pay).catch((e) =>
      console.error("[client-pay-direct] studio email failed", e)
    );
    await thankClient(service, subject, saved.id, sentAt, method);
    return jsonResponse({ ok: true, proofSentAt: sentAt });
  } catch (error) {
    console.error("[client-pay-direct]", error);
    return internalError("client-pay-direct", error);
  }
}));
