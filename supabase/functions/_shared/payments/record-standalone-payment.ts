import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { z } from "npm:zod@4.6.7";
import { MANUAL_PAYMENT_METHODS, payerReferenceFor } from "../email-dist/paymentMethods.js";
import { OWN_WAY_ID } from "./own-way-name.ts";
import { currencyOf } from "../email-dist/currency.js";
import { LEAD_CHANNELS } from "../email-dist/leadChannels.js";
import { SENT_BY_NAME_MAX } from "../email-dist/clientSources.js";
import { RECEIPT_EMAILS_SHAPE, receiptEmailColumns, type ReceiptEmailsInput } from "./receipt-emails.ts";
import { isRequestKeyClash, REQUEST_KEY_SHAPE, requestKeyColumn } from "./record-request-key.ts";

/**
 * Finance -> Payments -> "Record a payment" when it isn't linked to an enrolment, monthly plan,
 * project payment or booking (those go through their own paths so they land in the same place).
 * Who paid: a client of the studio, or someone not in the list, who is then added as a client
 * with the typed name (a payment always has a payer: payments.payment_payer). What it's for: an
 * offering the studio sells (linked by offering_id), or "Other" with a note. Documents and the
 * "not a tax document" confirmation follow as for any manual payment.
 */
export const StandalonePaymentSchema = z
  .object({
    person_id: z.string().guid().optional(),
    new_person: z
      .object({
        name: z.string().trim().min(1).max(200),
        email: z.string().trim().toLowerCase().email().optional(),
        /** Where they came from and who sent them: the client's own columns (clientColumnsFor). */
        came_from: z
          .object({
            came_from_channel: z.enum(LEAD_CHANNELS).nullable(),
            came_from_source_id: z.string().guid().nullable(),
            referred_by_person_id: z.string().guid().nullable(),
            referred_by_name: z.string().max(SENT_BY_NAME_MAX).nullable(),
          })
          .optional(),
      })
      .optional(),
    offering_id: z.string().guid().optional(),
    amount_minor: z.number().int().positive(),
    method: z.enum(MANUAL_PAYMENT_METHODS),
    note: z.string().max(500).optional(),
    /** PayPal only: the reference the studio typed (optional). */
    reference: z.string().max(200).optional(),
    /** 'other' only: which of the studio's own ways it was paid by (its id). */
    own_way: z.string().regex(OWN_WAY_ID).optional(),
    paid_on: z.string().optional(),
    send_confirmation: z.boolean().optional(),
    ...RECEIPT_EMAILS_SHAPE,
    ...REQUEST_KEY_SHAPE,
  })
  .refine((v) => Boolean(v.person_id) !== Boolean(v.new_person), {
    message: "Choose who paid",
    path: ["person_id"],
  });
export type StandalonePaymentInput = z.infer<typeof StandalonePaymentSchema>;

const METHOD_TEXT: Record<StandalonePaymentInput["method"], string> = {
  cash: "cash",
  bank_transfer: "bank transfer",
  bit: "Bit / PayBox",
  paypal: "PayPal",
  other: "other way",
};

/** Pure: the payment row for a standalone manual payment. */
export function standalonePaymentRow(input: {
  tenantId: string;
  personId: string;
  accountId: string | null;
  offering: { id: string; name: string } | null;
  amountMinor: number;
  currency: string;
  method: StandalonePaymentInput["method"];
  note?: string;
  /** PayPal only: the reference the studio typed. */
  reference?: string;
  /** 'other' only: the studio's own way ("Zelle"). */
  methodName?: string | null;
  paidAt: string;
  actorUserId: string;
  ref: string;
  /** Who is emailed the receipt once it is made. */
  receiptEmails?: ReceiptEmailsInput;
  /** The form's key: the same key again is the same payment. */
  requestKey?: string;
}) {
  const note = input.note?.trim();
  return {
    tenant_id: input.tenantId,
    account_id: input.accountId,
    person_id: input.personId,
    offering_id: input.offering?.id ?? null,
    engagement_id: null,
    billing_account_id: null,
    charge_type: "initial",
    provider: "manual",
    provider_payment_ref: input.ref,
    payment_method: input.method,
    payer_reference: payerReferenceFor(input.method, input.reference),
    payment_method_name: input.methodName ?? null,
    pretax_amount_minor: 0,
    vat_rate: 0,
    vat_amount_minor: 0,
    total_amount_minor: input.amountMinor,
    currency: input.currency.toUpperCase(),
    status: "succeeded",
    paid_at: input.paidAt,
    description: note || [input.offering?.name, `manual ${METHOD_TEXT[input.method]}`].filter(Boolean).join(" — "),
    created_by: input.actorUserId,
    approved_by: input.actorUserId,
    ...receiptEmailColumns(input.receiptEmails ?? {}),
    ...requestKeyColumn(input.requestKey),
  };
}

export type StandaloneResult =
  | { ok: true; paymentId: string; personId: string }
  | { ok: false; status: number; error: string; clash?: true };

/** Records the payment (and the new client, when needed). Documents are queued by the caller. */
export async function recordStandalonePayment(
  service: SupabaseClient,
  params: {
    tenantId: string;
    actorUserId: string;
    body: StandalonePaymentInput;
    paidAt: string;
    /** 'other' only: the studio's own way's name, read by the caller (recordedMethodName). */
    methodName?: string | null;
  },
): Promise<StandaloneResult> {
  const { tenantId, body } = params;

  let personId = body.person_id ?? null;
  let accountId: string | null = null;
  if (personId) {
    const { data: person } = await service
      .from("people")
      .select("id, tenant_id, account_id")
      .eq("id", personId)
      .maybeSingle();
    if (!person || person.tenant_id !== tenantId) return { ok: false, status: 404, error: "Client not found" };
    accountId = (person.account_id as string | null) ?? null;
  } else if (body.new_person) {
    // Typed as new, but the email is already a client's (one per studio): the payment is theirs.
    const { data: known, error: knownError } = body.new_person.email
      ? await service
        .from("people")
        .select("id, account_id")
        .eq("tenant_id", tenantId)
        .ilike("email", body.new_person.email.replace(/[\\%_]/g, "\\$&"))
        .limit(1)
        .maybeSingle()
      : { data: null, error: null };
    if (knownError) return { ok: false, status: 500, error: knownError.message };
    if (known) {
      personId = known.id as string;
      accountId = (known.account_id as string | null) ?? null;
      if (body.new_person.came_from) {
        // Only what is still empty on their page. First: if it can't be saved, nothing is recorded.
        const { error: fillError } = await service.rpc("client_came_from_fill", {
          p_tenant_id: tenantId,
          p_person_id: personId,
          p_came_from: body.new_person.came_from,
        });
        if (fillError) return { ok: false, status: 500, error: fillError.message };
      }
    }
  }
  if (!personId && body.new_person) {
    const { data: created, error } = await service
      .from("people")
      .insert({
        tenant_id: tenantId,
        name: body.new_person.name,
        email: body.new_person.email ?? null,
        ...body.new_person.came_from,
      })
      .select("id")
      .single();
    if (error || !created) return { ok: false, status: 500, error: error?.message ?? "Could not add the client" };
    personId = created.id as string;
    await service.from("audit_log").insert({
      tenant_id: tenantId,
      action: "CREATE",
      entity_type: "people",
      entity_id: personId,
      actor_id: params.actorUserId,
      after_state: { name: body.new_person.name, source: "record_payment" },
    });
  }
  if (!personId) return { ok: false, status: 400, error: "Choose who paid" };

  let offering: { id: string; name: string; currency: string | null } | null = null;
  if (body.offering_id) {
    const { data } = await service
      .from("offerings")
      .select("id, tenant_id, name, currency")
      .eq("id", body.offering_id)
      .maybeSingle();
    if (!data || data.tenant_id !== tenantId) return { ok: false, status: 404, error: "Offering not found" };
    offering = { id: data.id as string, name: data.name as string, currency: (data.currency as string | null) ?? null };
  }

  const { data: tenant } = await service.from("tenants").select("currency").eq("id", tenantId).single();

  const row = standalonePaymentRow({
    tenantId,
    personId,
    accountId,
    offering,
    amountMinor: body.amount_minor,
    currency: currencyOf(offering?.currency, tenant?.currency),
    method: body.method,
    note: body.note,
    reference: body.reference,
    methodName: params.methodName ?? undefined,
    paidAt: params.paidAt,
    actorUserId: params.actorUserId,
    receiptEmails: body,
    requestKey: body.request_key,
    ref: `manual_standalone_${personId}_${Date.now()}`,
  });
  const { data: payment, error: insertError } = await service.from("payments").insert(row).select("id").single();
  if (isRequestKeyClash(insertError)) return { ok: false, status: 409, error: "Already recorded", clash: true };
  if (insertError || !payment) return { ok: false, status: 500, error: insertError?.message ?? "Insert failed" };

  await service.from("audit_log").insert({
    tenant_id: tenantId,
    action: "manual_payment_recorded",
    entity_type: "payment",
    entity_id: payment.id,
    actor_id: params.actorUserId,
    after_state: {
      standalone: true,
      person_id: personId,
      offering_id: offering?.id ?? null,
      method: body.method,
      amount_minor: body.amount_minor,
    },
  });

  return { ok: true, paymentId: payment.id as string, personId };
}
