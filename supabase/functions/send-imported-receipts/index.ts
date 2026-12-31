import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { documentRouteFor, enqueueDocument } from "../_shared/enqueue-document.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import {
  type ImportedIncomeRow,
  importedPaymentRow,
  planImportedReceipt,
  notMadeReason,
  type RowResult,
  SendImportedReceiptsSchema,
} from "../_shared/payments/imported-receipt.ts";
import { currencyOf } from "../_shared/email-dist/currency.js";
import { type ReceiptPaymentFacts, receiptBox, receiptNeedsClientEmail } from "../_shared/email-dist/paymentReceipt.js";
import type { ManualPaymentMethod } from "../_shared/email-dist/paymentMethods.js";

/**
 * Finance -> Import -> "Make receipt" (one row) or "Make receipts" (ticked rows).
 * Each imported income row becomes a payment recorded by hand, paid on the row's date, and the
 * studio's invoicing service issues the receipt. Nothing is sent: the studio sends each one with
 * "Send receipt" (admin-resend-document) when it chooses.
 * The payer is the client the row is joined to, else the client with that email, else a new
 * client with the sheet's name and email. The email is optional unless the service needs one.
 * Rows with a receipt number from the old system, or already sent, are never sent again.
 * Every row that gets no receipt comes back with why (owner, 29 Dec 2026), the invoicing service's
 * own refusal included: enqueueDocument waits for its answer.
 */

const ROW_COLUMNS =
  "id, tenant_id, income_date, amount_minor, payer_name, payer_email, payment_method, job_name, receipt_book, receipt_number, payment_id, person_id, studio_method, receipt_comment, " +
  "person:people!imported_income_person_id_fkey(email, name)";

Deno.serve(withMonitoring("send-imported-receipts", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const auth = await requireAuthUser(req);
  if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status);

  const parsed = SendImportedReceiptsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonResponse({ error: "Invalid request body" }, 400);

  const service = createServiceClient();
  const { data: profile } = await service
    .from("user_profiles")
    .select("tenant_id, role")
    .eq("id", auth.user.id)
    .single();
  const roles = (profile?.role as string[] | null) ?? [];
  if (!profile?.tenant_id || !(roles.includes("tenant_admin") || roles.includes("super_admin"))) {
    return jsonResponse({ error: "tenant_admin role required" }, 403);
  }
  const tenantId = profile.tenant_id as string;

  const { data: tenant } = await service
    .from("tenants")
    .select("currency, invoicing_provider, green_invoice_document_type")
    .eq("id", tenantId)
    .single();
  // Only when the receipt can actually be issued: nothing is recorded otherwise.
  const route = documentRouteFor({
    invoicingProvider: tenant?.invoicing_provider as string | null | undefined,
    paymentProvider: "manual",
    documentKind: "sale",
    greenInvoiceDocumentType: tenant?.green_invoice_document_type as number | null | undefined,
  });
  if (route.route !== "queue") {
    return jsonResponse({ error: "receipts_unavailable", invoicing_provider: tenant?.invoicing_provider ?? null }, 409);
  }
  const currency = currencyOf(tenant?.currency);

  const ids = parsed.data.rows.map((r) => r.income_id);
  const { data: rows, error: rowsError } = await service
    .from("imported_income")
    .select(ROW_COLUMNS)
    .eq("tenant_id", tenantId)
    .in("id", ids);
  if (rowsError) return jsonResponse({ error: "Could not load the rows" }, 500);
  const needsEmail = receiptNeedsClientEmail(tenant?.invoicing_provider as string | null | undefined);
  const byId = new Map(((rows ?? []) as unknown as ImportedIncomeRow[]).map((r) => [r.id, r]));

  const results: RowResult[] = [];
  for (const request of parsed.data.rows) {
    const row = byId.get(request.income_id);
    const plan = planImportedReceipt(row, tenantId, { email: request.email, method: request.method }, needsEmail);
    if (!plan.ok || !row) {
      results.push({ income_id: request.income_id, ok: false, reason: plan.ok ? "not_found" : plan.reason });
      continue;
    }
    try {
      results.push(
        await sendOne(service, {
          tenantId,
          actorUserId: auth.user.id,
          row,
          currency,
          comment: request.comment,
          invoicingProvider: tenant?.invoicing_provider as string | null | undefined,
          needsEmail,
          ...plan,
        }),
      );
    } catch (err) {
      console.error("[send-imported-receipts] row failed", row.id, err);
      results.push({ income_id: row.id, ok: false, reason: "failed" });
    }
  }

  return jsonResponse({ results, sent: results.filter((r) => r.ok).length });
}));

async function sendOne(
  service: ReturnType<typeof createServiceClient>,
  params: {
    tenantId: string;
    actorUserId: string;
    row: ImportedIncomeRow;
    currency: string;
    email: string | null;
    name: string;
    method: ManualPaymentMethod;
    comment?: string;
    invoicingProvider: string | null | undefined;
    needsEmail: boolean;
  },
): Promise<RowResult> {
  const { tenantId, row } = params;

  // The client this row is linked to (24 Dec 2026), else the client with this email, else a
  // new one with the sheet's name. A linked row never makes a second client.
  let personId: string | null = null;
  let accountId: string | null = null;
  // Read again: the row before this one may have just made this payer's client.
  const { data: fresh } = await service.from("imported_income").select("person_id").eq("id", row.id).maybeSingle();
  const linkedId = (fresh?.person_id as string | null | undefined) ?? row.person_id ?? null;
  if (linkedId) {
    const { data: linkedClient } = await service
      .from("people")
      .select("id, account_id, email")
      .eq("tenant_id", tenantId)
      .eq("id", linkedId)
      .maybeSingle();
    personId = (linkedClient?.id as string | undefined) ?? null;
    accountId = (linkedClient?.account_id as string | null | undefined) ?? null;
    // The receipt is made with the client's own email: one that is only on the sheet's row goes
    // onto the client who has none (kept off when another client already has it).
    if (personId && params.email && !(linkedClient?.email as string | null | undefined)?.trim()) {
      const { error } = await service
        .from("people")
        .update({ email: params.email })
        .eq("id", personId)
        .eq("tenant_id", tenantId)
        .or("email.is.null,email.eq.");
      if (error && error.code !== "23505") throw error;
      // The service would refuse a client with no email: say whose email it is, and record nothing.
      if (error && params.needsEmail) {
        const { data: other } = await service
          .from("people")
          .select("name")
          .eq("tenant_id", tenantId)
          .ilike("email", params.email.replace(/[\\%_]/g, (c) => `\\${c}`))
          .limit(1)
          .maybeSingle();
        return { income_id: row.id, ok: false, reason: "email_in_use", name: (other?.name as string | undefined) ?? null };
      }
    }
  }
  if (!personId && params.email) {
    const { data: existing } = await service
      .from("people")
      .select("id, account_id")
      .eq("tenant_id", tenantId)
      .ilike("email", params.email.replace(/[\\%_]/g, (c) => `\\${c}`))
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    personId = (existing?.id as string | undefined) ?? null;
    accountId = (existing?.account_id as string | null | undefined) ?? null;
  }
  if (!personId) {
    const { data: created, error } = await service.rpc("job_resolve_client", {
      p_tenant_id: tenantId,
      p_person_id: null,
      p_name: params.name,
      p_email: params.email,
      p_phone: null,
    });
    const first = Array.isArray(created) ? created[0] : created;
    if (error || !first?.person_id) throw error ?? new Error("Could not add the client");
    personId = first.person_id as string;
    accountId = (first.account_id as string | null) ?? null;
    await service.from("audit_log").insert({
      tenant_id: tenantId,
      action: "CREATE",
      entity_type: "people",
      entity_id: personId,
      actor_id: params.actorUserId,
      after_state: { source: "send_imported_receipt", imported_income_id: row.id },
    });
    // The same payer's other payments belong to this new client too, so the next one never makes
    // a second client (rows the studio chose for itself stay as they are).
    await service
      .from("imported_income")
      .update({ person_id: personId, suggested_person_id: null })
      .eq("tenant_id", tenantId)
      .eq("payer_name", row.payer_name ?? "")
      .is("person_id", null)
      .eq("person_set_by_studio", false)
      .neq("id", row.id);
  }

  const { data: payment, error: insertError } = await service
    .from("payments")
    .insert(importedPaymentRow({
      tenantId,
      personId,
      accountId,
      row,
      name: params.name,
      method: params.method,
      currency: params.currency,
      actorUserId: params.actorUserId,
      comment: params.comment,
    }))
    .select("id")
    .single();
  if (insertError || !payment) {
    // A second press for the same row: the unique ref already holds its payment.
    if (insertError?.code === "23505") return { income_id: row.id, ok: false, reason: "already_sent" };
    throw insertError ?? new Error("Insert failed");
  }
  const paymentId = payment.id as string;

  const { data: linked, error: linkError } = await service
    .from("imported_income")
    // The row is linked to the client its receipt went to, so it shows on their page.
    .update({ payment_id: paymentId, payer_email: params.email ?? row.payer_email, person_id: personId, person_set_by_studio: true })
    .eq("id", row.id)
    .eq("tenant_id", tenantId)
    .is("payment_id", null)
    .select("id");
  if (linkError || !linked?.length) {
    // Never leave a payment the row doesn't point at: take it back out.
    await service.from("payments").delete().eq("id", paymentId);
    if (linkError) throw linkError;
    return { income_id: row.id, ok: false, reason: "already_sent" };
  }

  await service.from("audit_log").insert({
    tenant_id: tenantId,
    action: "manual_payment_recorded",
    entity_type: "payment",
    entity_id: paymentId,
    actor_id: params.actorUserId,
    after_state: {
      imported_income_id: row.id,
      person_id: personId,
      method: params.method,
      amount_minor: row.amount_minor,
      paid_on: row.income_date,
    },
  });

  await enqueueDocument(service, { tenantId, paymentId, documentKind: "sale" });

  const { data: after } = await service
    .from("payments")
    .select(
      "status, charge_type, provider, payment_method, external_document_id, external_document_number, invoice_url, " +
        "document_queue(status, document_kind, created_at, last_error), person:people!payments_person_id_fkey(email)",
    )
    .eq("id", paymentId)
    .maybeSingle();
  if (after) {
    const facts = after as unknown as ReceiptPaymentFacts & { person?: { email: string | null } | null };
    const box = receiptBox(facts, { invoicingProvider: params.invoicingProvider, clientEmail: facts.person?.email });
    const reason = notMadeReason(box);
    if (reason) {
      return {
        income_id: row.id,
        ok: false,
        reason,
        payment_id: paymentId,
        ...(box.state === "can_create" ? { problem: box.problem, answer: box.answer } : {}),
      };
    }
  }
  return { income_id: row.id, ok: true, payment_id: paymentId };
}
