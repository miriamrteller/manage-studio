import { z } from "npm:zod@4.6.7";
import {
  MANUAL_PAYMENT_METHODS,
  manualPaymentMethodFromText,
  type ManualPaymentMethod,
} from "../email-dist/paymentMethods.js";
import { RECEIPT_COMMENT } from "./receipt-emails.ts";
import type { ReceiptBox } from "../email-dist/paymentReceipt.js";
import type { ReceiptProblem } from "../email-dist/receiptProblems.js";
import { IMPORTED_PAYMENT_REF, MAX_RECEIPTS_PER_REQUEST } from "../email-dist/importedReceipts.js";

/**
 * Finance -> Import -> "Make receipt": an imported income row becomes a payment recorded by
 * hand, and the studio's invoicing service issues the receipt. Everything comes from the row
 * (amount, payer name, date, method); what the studio added was saved on it as they typed.
 * Pure helpers here; the edge function (send-imported-receipts) does the writes.
 */

export const SendImportedReceiptsSchema = z.object({
  rows: z
    .array(
      z.object({
        income_id: z.string().guid(),
        /** Typed or picked by the studio when the sheet had no email. */
        email: z.string().trim().toLowerCase().email().max(320).optional(),
        /** Chosen by the studio when the sheet's method isn't cash, bank transfer or Bit. */
        method: z.enum(MANUAL_PAYMENT_METHODS).optional(),
        /** The comment as the row showed it. Left out: the one saved on the row, else the wording it starts with. */
        comment: RECEIPT_COMMENT.optional(),
      }),
    )
    .min(1)
    .max(MAX_RECEIPTS_PER_REQUEST),
  /**
   * Make receipt (owner, 29 Dec 2026: "the create and send must be separate"): made now, sent only
   * when the studio presses "Send receipt". Always so now, whatever a page opened earlier asks.
   */
  create_only: z.boolean().optional(),
});
export type SendImportedReceiptsInput = z.infer<typeof SendImportedReceiptsSchema>;

export interface ImportedIncomeRow {
  id: string;
  tenant_id: string;
  income_date: string;
  amount_minor: number;
  payer_name: string | null;
  payer_email: string | null;
  payment_method: string | null;
  job_name: string | null;
  receipt_book: string | null;
  receipt_number: string | null;
  payment_id: string | null;
  /** The client the row is linked to (link_imported_income or the studio), if any. */
  person_id?: string | null;
  /** That client's own email and name. */
  person?: { email: string | null; name?: string | null } | null;
  /** How it was paid, chosen by the studio (save_imported_income_method). */
  studio_method?: string | null;
  /** The comment for its receipt, saved as the studio typed it (save_imported_income_comment). */
  receipt_comment?: string | null;
}

export type RowRefusal =
  | "not_found"
  | "already_sent"
  | "has_old_receipt"
  | "not_positive"
  | "no_name"
  | "no_email"
  /** The client has no email, and the one on the row belongs to someone else. */
  | "email_in_use"
  | "no_method";

/** Its receipt was asked for, and this is where the invoicing service left it. */
export type NotMadeReason = "refused" | "unsure" | "retrying";

/** Pure: what the invoicing service did with a receipt just asked for; null when it made it or hasn't answered yet. */
export function notMadeReason(box: ReceiptBox): NotMadeReason | null {
  if (box.state === "can_create") return "refused";
  if (box.state === "unsure") return "unsure";
  return box.state === "making" && box.retrying ? "retrying" : null;
}

/** Pure: what this row would be sent with, or why it can't be sent. */
export function planImportedReceipt(
  row: ImportedIncomeRow | null | undefined,
  tenantId: string,
  overrides: { email?: string; method?: ManualPaymentMethod },
  /** The invoicing service needs the client's email to make a receipt (receiptNeedsClientEmail). */
  needsEmail: boolean,
): { ok: true; email: string | null; method: ManualPaymentMethod; name: string } | { ok: false; reason: RowRefusal } {
  if (!row || row.tenant_id !== tenantId) return { ok: false, reason: "not_found" };
  if (row.payment_id) return { ok: false, reason: "already_sent" };
  if (row.receipt_number || row.receipt_book) return { ok: false, reason: "has_old_receipt" };
  if (!(row.amount_minor > 0)) return { ok: false, reason: "not_positive" };
  // A row with no payer's name, joined to a client: the client's own name.
  const name = row.payer_name?.trim() || row.person?.name?.trim();
  if (!name) return { ok: false, reason: "no_name" };
  const email = (overrides.email || row.person?.email || row.payer_email || "").trim().toLowerCase() || null;
  if (!email && needsEmail) return { ok: false, reason: "no_email" };
  const method = overrides.method ?? manualPaymentMethodFromText(row.studio_method) ?? manualPaymentMethodFromText(row.payment_method);
  if (!method) return { ok: false, reason: "no_method" };
  return { ok: true, email, method, name };
}

/** What a press on Make receipt did for one row. */
export type RowResult =
  | { income_id: string; ok: true; payment_id: string }
  | {
    income_id: string;
    ok: false;
    reason: RowRefusal | NotMadeReason | "failed";
    /** email_in_use: whose email it is. */
    name?: string | null;
    /** refused: why, and the invoicing service's own answer. The payment is recorded, so Make receipt tries again. */
    problem?: ReceiptProblem;
    answer?: string | null;
    payment_id?: string;
  };

/** Pure: noon UTC on the day the money arrived, so the date never shifts in Israel. */
export function paidAtForIncomeDate(incomeDate: string): string {
  return `${incomeDate.slice(0, 10)}T12:00:00.000Z`;
}

/** Pure: the payment row for one imported income row. */
export function importedPaymentRow(input: {
  tenantId: string;
  personId: string;
  accountId: string | null;
  row: ImportedIncomeRow;
  name: string;
  method: ManualPaymentMethod;
  currency: string;
  actorUserId: string;
  /** As the row showed it when Make was pressed. */
  comment?: string;
}) {
  return {
    tenant_id: input.tenantId,
    account_id: input.accountId,
    person_id: input.personId,
    offering_id: null,
    engagement_id: null,
    billing_account_id: null,
    charge_type: "initial",
    provider: "manual",
    // One payment per imported row: a second press hits the unique ref and changes nothing.
    provider_payment_ref: `${IMPORTED_PAYMENT_REF}${input.row.id}`,
    payment_method: input.method,
    pretax_amount_minor: 0,
    vat_rate: 0,
    vat_amount_minor: 0,
    total_amount_minor: input.row.amount_minor,
    currency: input.currency.toUpperCase(),
    status: "succeeded",
    paid_at: paidAtForIncomeDate(input.row.income_date),
    description: input.row.job_name?.trim() || null,
    document_name: input.name.slice(0, 200),
    document_comment: input.comment?.trim() || input.row.receipt_comment?.trim() || null,
    created_by: input.actorUserId,
    approved_by: input.actorUserId,
    // The client is emailed only when the studio ticks them and presses Send (owner, 29 Dec 2026).
    document_send_after_issue: false,
    // The studio's own copy never waits: it goes as soon as the receipt is made.
    document_copy_to_studio: true,
  };
}
