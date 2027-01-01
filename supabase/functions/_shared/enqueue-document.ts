import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { getEnv } from "./edge-runtime/env.ts";
import type { DocumentKind, SaleDocumentKind } from "./invoicing/types.ts";
import { clientDocumentKind, DOCUMENT_SETTING_COLUMNS } from "./payments/document-word.ts";

interface EnqueueParams {
  tenantId: string;
  paymentId: string;
  documentKind: DocumentKind;
}

const ISSUE_DOCUMENT_URL = getEnv("ISSUE_DOCUMENT_URL") ?? "";
const SYNC_ISSUE_DOCUMENT_IN_DEV = getEnv("SYNC_ISSUE_DOCUMENT_IN_DEV") === "true";

function isUniqueViolation(error: { code?: string; message?: string }): boolean {
  return error.code === "23505" || (error.message ?? "").includes("duplicate key");
}

/** Fire-and-forget invoke of issue-document (cron batch is the guarantee). */
async function invokeIssueDocument(payload: Record<string, unknown>): Promise<void> {
  if (!ISSUE_DOCUMENT_URL) return;
  try {
    await fetch(ISSUE_DOCUMENT_URL, {
      signal: AbortSignal.timeout(60_000), // Only a nudge: the queue's own run makes the document if this gives up.
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(getEnv("CRON_SECRET")
          ? { "x-cron-secret": getEnv("CRON_SECRET") ?? "" }
          : {}),
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.warn("[enqueueDocument] issue-document invoke failed:", err);
  }
}

async function processQueueInline(
  service: SupabaseClient,
  queueId: string,
): Promise<void> {
  const { processQueueRow } = await import("./invoicing/process-queue-row.ts");
  const { data: row, error } = await service
    .from("document_queue")
    .select("id, tenant_id, payment_id, document_kind, attempts, status")
    .eq("id", queueId)
    .single();

  if (error || !row) {
    console.warn("[enqueueDocument] inline process: queue row not found", queueId, error?.message);
    return;
  }

  await processQueueRow(service, row as {
    id: string;
    tenant_id: string;
    payment_id: string;
    document_kind: DocumentKind;
    attempts: number;
    status: string;
  });
}

/** True when the tenant's invoicing_provider is "none". */
export async function tenantIssuesNoDocuments(
  service: SupabaseClient,
  tenantId: string,
): Promise<boolean> {
  const { data } = await service
    .from("tenants")
    .select("invoicing_provider")
    .eq("id", tenantId)
    .maybeSingle();
  return data?.invoicing_provider === "none";
}

// The rule itself is written once in packages/shared/src/documentRoute.ts.
import { documentRouteFor, REFUND_ORIGINAL_UNKNOWN } from "./email-dist/documentRoute.js";
export {
  BUNDLED_ONLY_INVOICING,
  type DocumentRoute,
  documentRouteFor,
  NO_DOCUMENTS_YET_INVOICING,
} from "./email-dist/documentRoute.js";

const asKind = (v: string | null | undefined): SaleDocumentKind | null =>
  v === "receipt" || v === "tax_invoice_receipt" ? v : null;

/**
 * The document this queue row will be, fixed now so a later change of business status (or a retry)
 * never changes it.
 *  - A refund credits the document of the payment it refunds: the kind issued, else the kind its
 *    own queue row was given, else the kind asked for with its card charge. When none is known it
 *    is null, and the refund is not issued from OpalSwift (a guess could credit the wrong document).
 *  - A sale reuses the kind of an earlier queue row for the same payment (a receipt made again after
 *    a dead row), else the kind asked for with its card charge, else the studio's current type.
 */
export function fixedDocumentKind(input: {
  documentKind: DocumentKind;
  tenant: Parameters<typeof clientDocumentKind>[0];
  /** Refund: the original payment's issued_document_kind, queue row kind and charge-time kind. */
  originalIssuedKind?: string | null;
  originalQueuedKind?: string | null;
  originalAskedKind?: string | null;
  /** Sale: an earlier queue row's kind for this payment, and the kind asked for with its charge. */
  earlierQueuedKind?: string | null;
  askedKind?: string | null;
}): SaleDocumentKind | null {
  if (input.documentKind === "refund") {
    return asKind(input.originalIssuedKind) ?? asKind(input.originalQueuedKind) ?? asKind(input.originalAskedKind);
  }
  const earlier = asKind(input.earlierQueuedKind) ?? asKind(input.askedKind);
  if (earlier) return earlier;
  const current = clientDocumentKind(input.tenant);
  return current === "receipt" ? "receipt" : current === "invoice_receipt" ? "tax_invoice_receipt" : null;
}

/**
 * The kind given to a sale queue row for this payment, the oldest first. For a refund's original
 * only a row that succeeded or is still on its way counts (the credit then queues behind it):
 * a dead or dropped row's document was never issued.
 */
const ORIGINAL_ISSUED_OR_ON_ITS_WAY = ["pending", "processing", "succeeded"];

async function queuedKindOf(service: SupabaseClient, paymentId: string, onlyIssued: boolean): Promise<string | null> {
  let query = service
    .from("document_queue")
    .select("sale_document_kind")
    .eq("payment_id", paymentId)
    .eq("document_kind", "sale");
  if (onlyIssued) query = query.in("status", ORIGINAL_ISSUED_OR_ON_ITS_WAY);
  const { data, error } = await query
    .not("sale_document_kind", "is", null)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data?.sale_document_kind as string | null) ?? null;
}

export async function enqueueDocument(
  service: SupabaseClient,
  params: EnqueueParams,
): Promise<{ queued: boolean; queueId?: string; notIssued?: boolean; later?: boolean; reason?: typeof REFUND_ORIGINAL_UNKNOWN }> {
  const [{ data: tenant, error: tenantError }, { data: payment, error: paymentError }] = await Promise.all([
    service.from("tenants").select(DOCUMENT_SETTING_COLUMNS).eq("id", params.tenantId).maybeSingle(),
    service.from("payments").select("provider, receipt_later, refunds_payment_id, sale_document_kind").eq("id", params.paymentId)
      .maybeSingle(),
  ]);
  if (tenantError) throw tenantError;
  if (paymentError) throw paymentError;
  // The studio chose "Make it later" when it recorded this payment (owner, 29 Dec 2026): no receipt
  // until it presses Make receipt, whichever path got here. One rule, here, for every caller.
  if (params.documentKind === "sale" && payment?.receipt_later === true) {
    return { queued: false, later: true };
  }
  let original: { issued: string | null; queued: string | null; asked: string | null } = { issued: null, queued: null, asked: null };
  if (params.documentKind === "refund" && payment?.refunds_payment_id) {
    const originalId = payment.refunds_payment_id as string;
    const { data: row, error: originalError } = await service
      .from("payments")
      .select("issued_document_kind, sale_document_kind")
      .eq("id", originalId)
      .maybeSingle();
    if (originalError) throw originalError;
    original = {
      issued: (row?.issued_document_kind as string | null) ?? null,
      queued: asKind(row?.issued_document_kind as string | null) ? null : await queuedKindOf(service, originalId, true),
      asked: (row?.sale_document_kind as string | null) ?? null,
    };
  }
  const kindNow = (earlierQueuedKind: string | null) =>
    fixedDocumentKind({
      documentKind: params.documentKind,
      tenant,
      originalIssuedKind: original.issued,
      originalQueuedKind: original.queued,
      originalAskedKind: original.asked,
      earlierQueuedKind,
      askedKind: (payment?.sale_document_kind as string | null) ?? null,
    });
  // A refund's kind decides its route (Green Invoice); a sale's is only needed once it is queued.
  let fixedKind = params.documentKind === "refund" ? kindNow(null) : null;
  let decision = documentRouteFor({
    invoicingProvider: tenant?.invoicing_provider as string | null | undefined,
    paymentProvider: payment?.provider as string | null | undefined,
    documentKind: params.documentKind,
    // Green Invoice: a refund of a receipt gets no credit invoice; of a tax invoice-receipt, it does.
    greenInvoiceDocumentType: fixedKind
      ? (fixedKind === "receipt" ? 400 : 320)
      : tenant?.green_invoice_document_type as number | null | undefined,
  });

  // A studio with invoicing off (e.g. not a registered business) gets no tax
  // documents at all: nothing is queued, so nothing retries or alerts admins.
  if (decision.route === "skip_no_documents" || decision.route === "skip_issued_with_charge") {
    return { queued: false };
  }
  if (params.documentKind === "sale" && decision.route === "queue") {
    fixedKind = kindNow(await queuedKindOf(service, params.paymentId, false));
  }
  // A refund whose original document isn't known: never guess which one it credits.
  if (decision.route === "queue" && params.documentKind === "refund" && !fixedKind) {
    decision = {
      route: "not_issued",
      reason: `${REFUND_ORIGINAL_UNKNOWN}: the document this refund credits isn't recorded; issue the credit document in the invoicing service`,
    };
  }

  if (decision.route === "not_issued") {
    // One record per payment and kind: a replayed finalise must not add a second row.
    const { data: existing, error: existingError } = await service
      .from("document_queue")
      .select("id")
      .eq("payment_id", params.paymentId)
      .eq("document_kind", params.documentKind)
      .eq("status", "not_issued")
      .maybeSingle();
    if (existingError) throw existingError;
    const why: { reason?: typeof REFUND_ORIGINAL_UNKNOWN } =
      decision.reason.startsWith(REFUND_ORIGINAL_UNKNOWN) ? { reason: REFUND_ORIGINAL_UNKNOWN } : {};
    if (existing) return { queued: false, notIssued: true, ...why };
    const { error: notIssuedError } = await service.from("document_queue").insert({
      tenant_id: params.tenantId,
      payment_id: params.paymentId,
      document_kind: params.documentKind,
      status: "not_issued",
      last_error: decision.reason,
    });
    if (notIssuedError && !isUniqueViolation(notIssuedError)) throw notIssuedError;
    return { queued: false, notIssued: true, ...why };
  }

  const { data, error } = await service
    .from("document_queue")
    .insert({
      tenant_id: params.tenantId,
      payment_id: params.paymentId,
      document_kind: params.documentKind,
      status: "pending",
      sale_document_kind: fixedKind,
    })
    .select("id")
    .single();

  if (error) {
    if (isUniqueViolation(error)) {
      return { queued: false };
    }
    throw error;
  }

  const queueId = data.id as string;

  if (ISSUE_DOCUMENT_URL) {
    await invokeIssueDocument({ queue_id: queueId });
  } else if (SYNC_ISSUE_DOCUMENT_IN_DEV) {
    try {
      await processQueueInline(service, queueId);
    } catch (err) {
      console.warn("[enqueueDocument] inline processQueueRow failed:", err);
    }
  } else {
    console.warn(
      JSON.stringify({
        level: "warn",
        msg: "document_queue_pending_no_worker",
        queue_id: queueId,
        payment_id: params.paymentId,
        hint: "Set ISSUE_DOCUMENT_URL or SYNC_ISSUE_DOCUMENT_IN_DEV=true",
      }),
    );
  }

  return { queued: true, queueId };
}
