/**
 * Receipt copies emailed by the invoicing service (owner, 24 and 26 Dec 2026).
 *
 * Takbull emails a copy of every receipt, with the PDF attached, to the studio's private
 * receipts-<token>@ address (set when the studio saves Settings › Your receipts). The email worker
 * passes it to client-pay-direct ("email_in"), which calls handleReceiptCopyEmail. The PDF is
 * saved on the one payment of THAT studio with that receipt number. A copy that matches nothing
 * yet is kept aside and tried again (it can arrive before the payment's notice); one that matches
 * more than one payment is never guessed. Kept-aside copies are never shown to anyone.
 * When the studio asked for its own copy, the email is passed on to the address it chose.
 * Rules: packages/shared/src/receiptCopies.ts.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { getEnv } from "../edge-runtime/env.ts";
import { replyTokenFromBytes } from "../email-dist/emailReplies.js";
import { RECEIPTS_FOR_ACCOUNTANT_RELEASE_ID, receiptsAddress } from "../email-dist/receiptCopies.js";
import { ALWAYS_EARLY_SUBDOMAINS, isReleasedFor, RELEASES } from "../email-dist/releases.js";
import { studioDate } from "../email-dist/studioTime.js";
import type { EmailAttachment } from "../email-client.ts";
import { relayToStudio, type RelayPayload } from "../email-reply/relay.ts";
import {
  isReceiptCopySender,
  matchReceiptCopy,
  RECEIPT_COPY_MAX_BYTES,
  RECEIPT_COPY_RETRY_HOURS,
  receiptNumberFromFilename,
} from "../email-dist/receiptCopies.js";

export const RECEIPT_FILES_BUCKET = "legal-documents";

export interface ReceiptCopyEmail {
  messageId: string;
  fromEmail: string;
  fromName: string | null;
  subject: string;
  text: string;
  files: EmailAttachment[];
  dropped: string[];
}

/** Pure: a real PDF starts with "%PDF". */
export function isPdf(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}

export function paymentReceiptPath(tenantId: string, paymentId: string, number: string): string {
  return `receipts/${tenantId}/${paymentId}/${number}.pdf`;
}

type SaveResult = "saved" | "already_saved" | "held" | "skipped";

async function candidates(service: SupabaseClient, tenantId: string, number: string) {
  const { data, error } = await service
    .from("payments")
    .select("id, external_document_number, document_pdf_path")
    .eq("tenant_id", tenantId)
    .eq("external_document_number", number)
    .limit(5);
  if (error) throw new Error(error.message);
  return (data ?? []) as Array<{ id: string; external_document_number: string | null; document_pdf_path: string | null }>;
}

/** Put the file on the payment. Never replaces a file already there. */
async function attach(service: SupabaseClient, tenantId: string, paymentId: string, number: string, bytes: Uint8Array) {
  const path = paymentReceiptPath(tenantId, paymentId, number);
  const { error: upError } = await service.storage
    .from(RECEIPT_FILES_BUCKET)
    .upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (upError && !/exists|duplicate/i.test(upError.message)) throw new Error(upError.message);
  const { error } = await service
    .from("payments")
    .update({ document_pdf_path: path })
    .eq("id", paymentId)
    .eq("tenant_id", tenantId)
    .is("document_pdf_path", null);
  if (error) throw new Error(error.message);
}

/** One copy: on its payment, or kept aside. Throws only when nothing could be stored. */
export async function saveReceiptCopy(
  service: SupabaseClient,
  tenantId: string,
  messageId: string,
  number: string,
  bytes: Uint8Array,
): Promise<SaveResult> {
  const match = matchReceiptCopy(number, await candidates(service, tenantId, number));
  if (match.kind === "already_saved") return "already_saved";
  if (match.kind === "match") {
    await attach(service, tenantId, match.paymentId, number, bytes);
    return "saved";
  }
  const path = `receipt-copies-held/${tenantId}/${crypto.randomUUID()}.pdf`;
  const { error: upError } = await service.storage
    .from(RECEIPT_FILES_BUCKET)
    .upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (upError) throw new Error(upError.message);
  const { error } = await service.from("receipt_copies_held").insert({
    tenant_id: tenantId,
    message_id: messageId,
    document_number: number,
    file_path: path,
    reason: match.kind,
  });
  if (error) {
    await service.storage.from(RECEIPT_FILES_BUCKET).remove([path]).catch(() => undefined);
    // The same email again: already kept.
    if (error.code === "23505") return "held";
    throw new Error(error.message);
  }
  return "held";
}

/**
 * The email that came to a studio's receipts address. "unknown": not a studio's address, or not
 * from the invoicing service (the worker passes it on like any unrouted mail). "failed": nothing
 * could be stored or passed on, so the worker makes the sender's server try again later.
 */
export async function handleReceiptCopyEmail(
  service: SupabaseClient,
  token: string,
  email: ReceiptCopyEmail,
): Promise<{ result: "unknown" } | { result: "failed" } | { result: "ok"; saved: number; held: number; relayed: string }> {
  const { data: tenant } = await service
    .from("receipt_copy_addresses")
    .select("tenant_id, forward_to")
    .eq("token", token)
    .maybeSingle();
  if (!tenant || !isReceiptCopySender(email.fromEmail)) return { result: "unknown" };
  const tenantId = tenant.tenant_id as string;

  let saved = 0;
  let held = 0;
  try {
    for (const f of email.files) {
      const number = receiptNumberFromFilename(f.filename);
      if (!number || !isPdf(f.content) || f.content.length > RECEIPT_COPY_MAX_BYTES) continue;
      const r = await saveReceiptCopy(service, tenantId, email.messageId, number, f.content);
      if (r === "saved") saved += 1;
      if (r === "held") held += 1;
    }
  } catch (e) {
    console.error("[receipt-copy] saving failed", String(e));
    return { result: "failed" };
  }

  const forwardTo = (tenant.forward_to as string | null)?.trim();
  let relayed = "not_asked";
  if (forwardTo) {
    const payload: RelayPayload = {
      fromEmail: email.fromEmail,
      fromName: email.fromName,
      subject: email.subject,
      text: email.text,
      note: null,
      dropped: email.dropped,
      to: forwardTo,
    };
    relayed = await relayToStudio(service, tenantId, email.messageId, payload, email.files);
    // Saved but not passed on and not kept: the copy is on the payment, so don't make the
    // sender try again (that would only repeat the save). Logged.
    if (relayed === "failed") console.error("[receipt-copy] passing the copy on failed", tenantId);
  }
  return { result: "ok", saved, held, relayed };
}

/** Pure: whether a kept-aside copy is due another look (try n waits n² minutes), within the retry window. */
export function heldCopyDue(createdAt: string, attempts: number, now: Date): boolean {
  const age = now.getTime() - new Date(createdAt).getTime();
  if (age > RECEIPT_COPY_RETRY_HOURS * 3_600_000) return false;
  return age >= attempts * attempts * 60_000;
}

/** Copies that came before their payment's number: put them on it once it's there. */
export async function retryHeldReceiptCopies(service: SupabaseClient, now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - RECEIPT_COPY_RETRY_HOURS * 3_600_000).toISOString();
  const { data, error } = await service
    .from("receipt_copies_held")
    .select("id, tenant_id, document_number, file_path, attempts, created_at")
    .eq("reason", "not_yet")
    .gte("created_at", since)
    .order("created_at")
    .limit(50);
  if (error) {
    console.error("[receipt-copy] load held copies failed", error.message);
    return 0;
  }
  let placed = 0;
  for (const row of data ?? []) {
    if (!heldCopyDue(row.created_at as string, Number(row.attempts ?? 0), now)) continue;
    try {
      const tenantId = row.tenant_id as string;
      const number = row.document_number as string;
      const match = matchReceiptCopy(number, await candidates(service, tenantId, number));
      if (match.kind === "match") {
        const { data: blob, error: dl } = await service.storage.from(RECEIPT_FILES_BUCKET).download(row.file_path as string);
        if (dl || !blob) throw new Error(dl?.message ?? "missing_file");
        await attach(service, tenantId, match.paymentId, number, new Uint8Array(await blob.arrayBuffer()));
      }
      if (match.kind === "match" || match.kind === "already_saved") {
        await service.storage.from(RECEIPT_FILES_BUCKET).remove([row.file_path as string]);
        await service.from("receipt_copies_held").delete().eq("id", row.id);
        placed += 1;
        continue;
      }
      await service
        .from("receipt_copies_held")
        .update({ attempts: Number(row.attempts ?? 0) + 1, reason: match.kind })
        .eq("id", row.id);
    } catch (e) {
      console.error("[receipt-copy] held copy retry failed", row.id, String(e));
      await service.from("receipt_copies_held").update({ attempts: Number(row.attempts ?? 0) + 1 }).eq("id", row.id);
    }
  }
  return placed;
}

// ── The studio's private address, set as Takbull's copy address ─────────────────────────────


function platformDomain(): string | null {
  const domain = getEnv("PLATFORM_EMAIL_DOMAIN")?.trim().replace(/^@/, "").toLowerCase();
  return domain || null;
}

/** Whether this studio has the feature yet (release list, as the app decides it). */
export function receiptCopiesReleased(tenant: { subdomain?: string | null; early_features?: boolean | null }): boolean {
  const release = RELEASES.find((r) => r.id === RECEIPTS_FOR_ACCOUNTANT_RELEASE_ID);
  if (!release) return true;
  const own = ALWAYS_EARLY_SUBDOMAINS.has(String(tenant.subdomain ?? "").toLowerCase());
  return isReleasedFor(release, studioDate(), tenant.early_features === true || own, own);
}

/**
 * The studio's receipts address, made once. Null when the feature hasn't reached the studio or
 * the platform email domain isn't set: then nothing changes in Takbull.
 */
export async function studioReceiptsAddress(service: SupabaseClient, tenantId: string): Promise<{ address: string; forwardTo: string | null } | null> {
  const domain = platformDomain();
  if (!domain) return null;
  const { data: tenant } = await service
    .from("tenants")
    .select("subdomain, early_features")
    .eq("id", tenantId)
    .maybeSingle();
  if (!tenant || !receiptCopiesReleased(tenant as { subdomain: string; early_features: boolean })) return null;
  const mine = () => service.from("receipt_copy_addresses").select("token, forward_to").eq("tenant_id", tenantId).maybeSingle();
  let { data: row } = await mine();
  if (!row) {
    const fresh = replyTokenFromBytes(crypto.getRandomValues(new Uint8Array(24)));
    // Made once: a second Save at the same moment keeps the first token.
    await service.from("receipt_copy_addresses").upsert({ tenant_id: tenantId, token: fresh }, { onConflict: "tenant_id", ignoreDuplicates: true });
    ({ data: row } = await mine());
  }
  if (!row?.token) return null;
  return { address: receiptsAddress(row.token as string, domain), forwardTo: (row.forward_to as string | null) ?? null };
}

// ── Opening and downloading a studio's receipts ──────────────────────────────────────────────

/** Signed links last this long: enough for a download of a year's receipts. */
const SIGNED_SECONDS = 15 * 60;

interface FileRow {
  id: string;
  invoice_url: string | null;
  document_pdf_path: string | null;
  external_document_id: string | null;
  external_document_number: string | null;
}

/**
 * Where a receipt we only have a provider link for (YPay) is kept: we fetch it once and store it,
 * so the studio's copy never depends on that link staying alive. Null when it can't be fetched.
 */
async function storeFromLink(service: SupabaseClient, tenantId: string, row: FileRow): Promise<string | null> {
  if (!row.invoice_url || !/^https:\/\//i.test(row.invoice_url)) return null;
  try {
    const res = await fetch(row.invoice_url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!isPdf(bytes) || bytes.length > RECEIPT_COPY_MAX_BYTES) return null;
    const number = (row.external_document_number ?? row.external_document_id ?? "receipt").replace(/[^A-Za-z0-9-]/g, "");
    await attach(service, tenantId, row.id, number || "receipt", bytes);
    const { data } = await service.from("payments").select("document_pdf_path").eq("id", row.id).maybeSingle();
    return (data?.document_pdf_path as string | null) ?? null;
  } catch (e) {
    console.error("[receipt-copy] fetching a receipt link failed", row.id, String(e));
    return null;
  }
}

/**
 * Short-lived links to the receipts of these payments, this studio's only. A payment with no
 * file is left out (the app lists it as "not in the file").
 */
export async function receiptFileLinks(
  service: SupabaseClient,
  tenantId: string,
  paymentIds: readonly string[],
): Promise<Array<{ payment_id: string; url: string }>> {
  const out: Array<{ payment_id: string; url: string }> = [];
  for (let i = 0; i < paymentIds.length; i += 200) {
    const { data, error } = await service
      .from("payments")
      .select("id, invoice_url, document_pdf_path, external_document_id, external_document_number")
      .eq("tenant_id", tenantId)
      .in("id", paymentIds.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as FileRow[]) {
      if (!row.external_document_id && !row.external_document_number) continue;
      const path = row.document_pdf_path ?? (await storeFromLink(service, tenantId, row));
      if (!path) continue;
      const { data: signed } = await service.storage.from(RECEIPT_FILES_BUCKET).createSignedUrl(path, SIGNED_SECONDS);
      if (signed?.signedUrl) out.push({ payment_id: row.id, url: signed.signedUrl });
    }
  }
  return out;
}
