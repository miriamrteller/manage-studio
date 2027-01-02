import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { persistPaymentDocumentFields } from "../payments/bundled-document.ts";
import {
  paymentNeedsClientDocumentEmail,
  sendPaymentDocumentClientEmail,
} from "../payments/send-payment-document-client-email.ts";
import { buildCanonicalDocumentInput } from "./build-canonical-input.ts";
import {
  backoffScheduledFor,
  MAX_DOCUMENT_ATTEMPTS,
  STALE_PROCESSING_MINUTES,
} from "./backoff.ts";
import { getInvoicingProviderForTenant } from "./index.ts";
import type { DocumentKind } from "./types.ts";
import { InvoicingProviderError } from "./types.ts";

export interface QueueRow {
  id: string;
  tenant_id: string;
  payment_id: string;
  document_kind: DocumentKind;
  attempts: number;
  status: string;
}

/**
 * A row left 'processing' past the cutoff: the run stopped while it may have been talking to
 * the invoicing service, so the document may exist. It becomes 'unsure' (the studio checks
 * once), never 'pending' again: a blind retry could number a second legal document.
 */
export async function resetStaleProcessingRows(service: SupabaseClient): Promise<number> {
  const cutoff = new Date(Date.now() - STALE_PROCESSING_MINUTES * 60 * 1000).toISOString();
  const { data, error } = await service
    .from("document_queue")
    .update({ status: "unsure", processing_started_at: null, last_error: "The run stopped before the invoicing service answered" })
    .eq("status", "processing") // every studio's stale rows: a sweep over the whole queue, by design
    .lt("processing_started_at", cutoff)
    .select("id");

  if (error) {
    console.error("[issue-document] stale sweep failed:", error.message);
    return 0;
  }
  return data?.length ?? 0;
}

export async function processQueueRow(
  service: SupabaseClient,
  row: QueueRow,
): Promise<"succeeded" | "retry" | "dead" | "unsure" | "taken"> {
  const now = new Date().toISOString();

  // Take the row only if it is still waiting. Two runs at once (a second press, the cron and an
  // inline call, a replayed invoke) can't both get it, so the invoicing service is asked once.
  const { data: locked, error: lockError } = await service
    .from("document_queue")
    .update({ status: "processing", processing_started_at: now })
    .eq("id", row.id)
    .eq("tenant_id", row.tenant_id)
    .eq("status", "pending")
    .select("id, sale_document_kind");

  if (lockError) {
    console.error("[issue-document] lock failed:", lockError.message);
    return "retry";
  }
  if (!locked?.length) return "taken";

  // Set once the invoicing service has made the document. From then on nothing may send this row
  // back to "pending": a second run would number a second legal document.
  let made: { externalDocumentId: string; externalDocumentNumber?: string | null } | null = null;
  try {
    const { data: paymentRow, error: paymentLookupError } = await service
      .from("payments")
      .select("id, provider_payment_ref, external_document_id, provider, payment_method")
      .eq("id", row.payment_id)
      .maybeSingle();

    if (paymentLookupError) {
      throw new InvoicingProviderError(`Payment lookup failed: ${paymentLookupError.message}`, {
        retryable: true,
      });
    }
    if (!paymentRow) {
      throw new InvoicingProviderError("Payment not found for document queue row", {
        retryable: false,
      });
    }

    // Idempotency guard BEFORE calling the provider: a sale document already on the
    // payment (bundled callback landed first, or a replayed/duplicate queue row) must
    // never be issued twice — the provider would number a second legal document.
    if (row.document_kind === "sale" && paymentRow.external_document_id) {
      await setRowStatus(service, row, { status: "succeeded", succeeded_at: now, last_error: null });
      await deliverClientDocumentEmail(service, row.tenant_id, row.payment_id, paymentRow);
      return "succeeded";
    }

    const fixed = (locked[0] as { sale_document_kind?: string | null }).sale_document_kind;
    const input = await buildCanonicalDocumentInput(service, {
      paymentId: row.payment_id,
      documentKind: row.document_kind,
      // A retry uses the type chosen when it was queued, whatever the business status is now.
      saleDocumentKind: fixed === "receipt" || fixed === "tax_invoice_receipt" ? fixed : null,
    });
    const provider = await getInvoicingProviderForTenant(service, row.tenant_id);
    await provider.authenticate(service, row.tenant_id);
    const result = await provider.issueDocument(service, input);
    made = result;

    // Shared persist + audit trail (same as Grow / iCount / Invoice4U bundled path).
    await persistPaymentDocumentFields(service, {
      tenantId: row.tenant_id,
      paymentId: row.payment_id,
      providerPaymentRef:
        (paymentRow.provider_payment_ref as string | null) ?? row.payment_id,
      externalDocumentId: result.externalDocumentId,
      externalDocumentNumber: result.externalDocumentNumber,
      documentUrl: result.documentUrl,
      documentKind: result.documentKind ?? null,
      skipIfPresent: true,
    });

    await setRowStatus(service, row, { status: "succeeded", succeeded_at: now, last_error: null });

    if (row.document_kind === "sale") {
      await deliverClientDocumentEmail(service, row.tenant_id, row.payment_id, paymentRow);
    }

    return "succeeded";
  } catch (err) {
    const retryable =
      err instanceof InvoicingProviderError ? err.retryable : true;
    const message = err instanceof Error ? err.message : "Unknown error";
    const nextAttempts = row.attempts + 1;
    const isDead = !retryable || nextAttempts >= MAX_DOCUMENT_ATTEMPTS;

    // No clear answer: it may have been made. Never retried on its own (owner, 24 Dec 2026).
    // Made, but saving it here failed: the same, so the studio checks once and nothing is made twice.
    if (made || (err instanceof InvoicingProviderError && err.outcomeUnknown)) {
      await setRowStatus(service, row, {
        status: "unsure",
        attempts: nextAttempts,
        last_error: made
          ? `Made in the invoicing service (number ${made.externalDocumentNumber ?? made.externalDocumentId}), but saving it here failed: ${message}`
          : message,
        processing_started_at: null,
      });
      return "unsure";
    }

    await setRowStatus(service, row, {
      status: isDead ? "dead" : "pending",
      attempts: nextAttempts,
      last_error: message,
      processing_started_at: null,
      scheduled_for: isDead ? now : backoffScheduledFor(nextAttempts),
    });

    if (isDead) {
      const { data: existingAlert, error: alertReadError } = await service
        .from("audit_log")
        .select("id")
        .eq("tenant_id", row.tenant_id)
        .eq("action", "document_queue_dead_alert")
        .eq("entity_id", row.id)
        .maybeSingle();

      // A failed read is not "no alert yet": add none rather than a second one. The row stays dead.
      if (alertReadError) {
        console.error("[issue-document] dead alert check failed:", alertReadError.message);
      } else if (!existingAlert) {
        const { error: alertError } = await service.from("audit_log").insert({
          tenant_id: row.tenant_id,
          action: "document_queue_dead_alert",
          entity_type: "document_queue",
          entity_id: row.id,
          after_state: { payment_id: row.payment_id, last_error: message },
        });
        if (alertError) console.error("[issue-document] dead alert save failed:", alertError.message);
      }
    }

    return isDead ? "dead" : "retry";
  }
}

/**
 * Saves the row's new status, for this studio only. If the save fails the row stays
 * 'processing', and the stale sweep later makes it 'unsure' (the studio checks once), so it
 * is never sent again on its own; the failure is logged.
 */
async function setRowStatus(
  service: SupabaseClient,
  row: QueueRow,
  fields: Record<string, unknown>,
): Promise<void> {
  const { error } = await service
    .from("document_queue")
    .update(fields)
    .eq("id", row.id)
    .eq("tenant_id", row.tenant_id);
  if (error) console.error("[issue-document] status save failed:", { rowId: row.id, status: fields.status, message: error.message });
}

/**
 * Offline money (cash / bank transfer) is documented standalone, so the app emails
 * the client; card providers send their own. Best-effort: failures are audited and
 * check-missing-documents retries until `payment_document_client_email_sent`.
 */
async function deliverClientDocumentEmail(
  service: SupabaseClient,
  tenantId: string,
  paymentId: string,
  payment: { provider?: string | null; payment_method?: string | null },
): Promise<void> {
  if (
    !paymentNeedsClientDocumentEmail({
      provider: payment.provider ?? null,
      payment_method: payment.payment_method ?? null,
    })
  ) {
    return;
  }
  try {
    await sendPaymentDocumentClientEmail(service, { tenantId, paymentId });
  } catch (err) {
    console.error("[issue-document] client document email failed:", err);
  }
}
