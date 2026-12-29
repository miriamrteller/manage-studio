import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { platformBillingHq } from "./index.ts";
import { markTrialLeadWon } from "../../platform-hq-leads.ts";

/**
 * HQ takes OpalSwift's plan payments (owner, 23 Dec 2026). When a payment went through HQ's own
 * Takbull account, the paying studio is an HQ client (one person in HQ, platform_hq_clients) and
 * the payment is recorded as an HQ payment, linked to the receipt Takbull issued for it. No
 * second receipt is made: nothing is queued for a document. Refunds are recorded as refund rows
 * against the payment, as process-refund does.
 *
 * Recording never stops a payment: a failure is logged and the payment stands.
 * These clients get none of HQ's automatic client emails (auto-email-send leaves them out).
 */
export type HqChargeType = "initial" | "renewal" | "setup" | "adjustment";

export interface HqPaymentInput {
  studioTenantId: string;
  chargeType: HqChargeType;
  amountAgorot: number;
  description: string;
  /** Takbull's transaction number, or its order id for a saved-card charge. Unique per payment. */
  providerRef: string;
  /** Takbull's receipt for it, when its answer named one. */
  documentId?: string | null;
  documentNumber?: string | null;
  paidAt?: string;
}

/** The HQ person for a paying studio, made the first time. */
export async function ensureHqClient(service: SupabaseClient, hqTenantId: string, studioTenantId: string): Promise<string> {
  const existing = await service.from("platform_hq_clients").select("hq_person_id").eq("tenant_id", studioTenantId).maybeSingle();
  const known = (existing.data as { hq_person_id?: string } | null)?.hq_person_id;
  if (known) return known;
  const { data: studio } = await service.from("tenants").select("name, contact_email").eq("id", studioTenantId).maybeSingle();
  const name = ((studio as { name?: string } | null)?.name ?? "").trim() || "Studio";
  const email = ((studio as { contact_email?: string | null } | null)?.contact_email ?? "").trim() || null;
  // Someone who already is an HQ client (they booked a call there) stays one person. If that person
  // is another studio's client already, this studio gets a person of its own, without the address
  // (an address is one person in a studio).
  const { data: sameEmail } = email
    ? await service.from("people").select("id").eq("tenant_id", hqTenantId).ilike("email", email.replace(/[\\%_]/g, "\\$&")).limit(1)
    : { data: [] };
  const found = ((sameEmail ?? []) as Array<{ id: string }>)[0]?.id ?? null;
  const { data: taken } = found
    ? await service.from("platform_hq_clients").select("tenant_id").eq("hq_person_id", found).maybeSingle()
    : { data: null };
  let personId = found && !taken ? found : null;
  const made = !personId;
  if (!personId) {
    const { data: person, error } = await service
      .from("people")
      .insert({ tenant_id: hqTenantId, name, email: found ? null : email, status: "active" })
      .select("id")
      .single();
    if (error || !person?.id) throw error ?? new Error("HQ client not saved");
    personId = person.id as string;
  }
  const { error: linkError } = await service
    .from("platform_hq_clients")
    .insert({ tenant_id: studioTenantId, hq_tenant_id: hqTenantId, hq_person_id: personId });
  if (linkError) {
    // Another payment made the client first: use that one and take ours back.
    if (made) await service.from("people").delete().eq("id", personId);
    const again = await service.from("platform_hq_clients").select("hq_person_id").eq("tenant_id", studioTenantId).maybeSingle();
    const winner = (again.data as { hq_person_id?: string } | null)?.hq_person_id;
    if (!winner) throw linkError;
    return winner;
  }
  return personId;
}

/** Records one payment in HQ, once per Takbull reference. Returns the HQ payment id, or null. */
export async function recordHqPayment(service: SupabaseClient, input: HqPaymentInput): Promise<string | null> {
  try {
    const hq = await platformBillingHq(service);
    if (!hq) return null;
    const { data: already } = await service
      .from("payments")
      .select("id")
      .eq("tenant_id", hq.tenantId)
      .eq("provider_payment_ref", input.providerRef)
      .maybeSingle();
    if (already?.id) return already.id as string;
    const personId = await ensureHqClient(service, hq.tenantId, input.studioTenantId);
    // A trial studio that pays: its HQ lead is won.
    await markTrialLeadWon(service, input.studioTenantId);
    const now = input.paidAt ?? new Date().toISOString();
    const { data, error } = await service
      .from("payments")
      .insert({
        tenant_id: hq.tenantId,
        person_id: personId,
        charge_type: input.chargeType,
        provider: "takbull",
        provider_payment_ref: input.providerRef,
        payment_method: "card",
        pretax_amount_minor: input.amountAgorot,
        vat_rate: 0,
        vat_amount_minor: 0,
        total_amount_minor: input.amountAgorot,
        currency: "ILS",
        status: "succeeded",
        paid_at: now,
        description: input.description,
        ...(input.documentId ? { external_document_id: input.documentId, invoice_issued_at: now } : {}),
        ...(input.documentNumber ? { external_document_number: input.documentNumber } : {}),
      })
      .select("id")
      .single();
    if (error) throw error;
    return (data?.id as string | undefined) ?? null;
  } catch (err) {
    console.error("HQ ledger: payment not recorded", input.studioTenantId, input.providerRef, err);
    return null;
  }
}

/** Records a refund of an HQ payment (found by its Takbull reference), once per refund reference. */
export async function recordHqRefund(
  service: SupabaseClient,
  input: { studioTenantId: string; originalRef: string; amountAgorot: number; refundRef: string; description: string },
): Promise<void> {
  try {
    const hq = await platformBillingHq(service);
    if (!hq) return;
    const { data: original } = await service
      .from("payments")
      .select("id, person_id, total_amount_minor, refund_amount_minor")
      .eq("tenant_id", hq.tenantId)
      .eq("provider_payment_ref", input.originalRef)
      .maybeSingle();
    if (!original?.id) {
      console.error("HQ ledger: refund of a payment HQ has no record of", input.studioTenantId, input.originalRef);
      return;
    }
    const { data: already } = await service
      .from("payments")
      .select("id")
      .eq("tenant_id", hq.tenantId)
      .eq("provider_payment_ref", input.refundRef)
      .maybeSingle();
    if (already?.id) return;
    const total = Number(original.total_amount_minor) || 0;
    const refunded = (Number(original.refund_amount_minor) || 0) + input.amountAgorot;
    const now = new Date().toISOString();
    await service
      .from("payments")
      .update({ status: refunded >= total ? "refunded" : "partially_refunded", refund_amount_minor: refunded, refunded_at: now })
      .eq("id", original.id);
    const { error } = await service.from("payments").insert({
      tenant_id: hq.tenantId,
      person_id: original.person_id,
      charge_type: "refund",
      provider: "takbull",
      provider_payment_ref: input.refundRef,
      payment_method: "card",
      pretax_amount_minor: 0,
      vat_rate: 0,
      vat_amount_minor: 0,
      total_amount_minor: -input.amountAgorot,
      currency: "ILS",
      status: "succeeded",
      paid_at: now,
      refunds_payment_id: original.id,
      description: input.description,
    });
    if (error) throw error;
  } catch (err) {
    console.error("HQ ledger: refund not recorded", input.studioTenantId, input.refundRef, err);
  }
}
