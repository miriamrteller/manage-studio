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
import { documentRouteFor } from "./email-dist/documentRoute.js";
export {
  BUNDLED_ONLY_INVOICING,
  type DocumentRoute,
  documentRouteFor,
  NO_DOCUMENTS_YET_INVOICING,
} from "./email-dist/documentRoute.js";

/**
 * The document this queue row will be, fixed now so a later change of business status (or a retry)
 * never changes it. A refund credits the document that was actually issued for the payment it
 * refunds; when that isn't known, and for a sale, the studio's current type.
 */
export function fixedDocumentKind(input: {
  documentKind: DocumentKind;
  tenant: Parameters<typeof clientDocumentKind>[0];
  originalIssuedKind?: string | null;
}): SaleDocumentKind | null {
  if (input.documentKind === "refund") {
    if (input.originalIssuedKind === "receipt" || input.originalIssuedKind === "tax_invoice_receipt") {
      return input.originalIssuedKind;
    }
  }
  const current = clientDocumentKind(input.tenant);
  return current === "receipt" ? "receipt" : current === "invoice_receipt" ? "tax_invoice_receipt" : null;
}

export async function enqueueDocument(
  service: SupabaseClient,
  params: EnqueueParams,
): Promise<{ queued: boolean; queueId?: string; notIssued?: boolean; later?: boolean }> {
  const [{ data: tenant, error: tenantError }, { data: payment, error: paymentError }] = await Promise.all([
    service.from("tenants").select(DOCUMENT_SETTING_COLUMNS).eq("id", params.tenantId).maybeSingle(),
    service.from("payments").select("provider, receipt_later, refunds_payment_id").eq("id", params.paymentId).maybeSingle(),
  ]);
  if (tenantError) throw tenantError;
  if (paymentError) throw paymentError;
  // The studio chose "Make it later" when it recorded this payment (owner, 29 Dec 2026): no receipt
  // until it presses Make receipt, whichever path got here. One rule, here, for every caller.
  if (params.documentKind === "sale" && payment?.receipt_later === true) {
    return { queued: false, later: true };
  }
  let originalIssuedKind: string | null = null;
  if (params.documentKind === "refund" && payment?.refunds_payment_id) {
    const { data: original, error: originalError } = await service
      .from("payments")
      .select("issued_document_kind")
      .eq("id", payment.refunds_payment_id as string)
      .maybeSingle();
    if (originalError) throw originalError;
    originalIssuedKind = (original?.issued_document_kind as string | null) ?? null;
  }
  const fixedKind = fixedDocumentKind({ documentKind: params.documentKind, tenant, originalIssuedKind });
  const decision = documentRouteFor({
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

  if (decision.route === "not_issued") {
    // One record per payment and kind: a replayed finalise must not add a second row.
    const { data: existing } = await service
      .from("document_queue")
      .select("id")
      .eq("payment_id", params.paymentId)
      .eq("document_kind", params.documentKind)
      .eq("status", "not_issued")
      .maybeSingle();
    if (existing) return { queued: false, notIssued: true };
    const { error: notIssuedError } = await service.from("document_queue").insert({
      tenant_id: params.tenantId,
      payment_id: params.paymentId,
      document_kind: params.documentKind,
      status: "not_issued",
      last_error: decision.reason,
    });
    if (notIssuedError && !isUniqueViolation(notIssuedError)) throw notIssuedError;
    return { queued: false, notIssued: true };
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
