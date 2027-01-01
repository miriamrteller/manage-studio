import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { readTenantAdminNotificationEmails } from "../enrolment-recipient.ts";
import { sendLoggedAnnouncementOnce } from "../logged-announcement.ts";
import { TENANT_SENDER_COLUMNS } from "../notification-from.ts";
import { chargeCheckStudioEmail } from "../booking-change.ts";
import { formatCurrency } from "../email-dist/format.js";
import { currencyOf } from "../email-dist/currency.js";
import { languageOf } from "../email-dist/i18n/languages.js";

/** A card charge still waiting this long after its unclear answer: the studio is told. */
export const UNCLEAR_CHARGE_WAIT_MS = 24 * 60 * 60_000;
/** Looked back this far, so each is told about once and old ones aren't raised again. */
export const UNCLEAR_CHARGE_LOOK_BACK_DAYS = 30;
const PAGE = 500;

/**
 * The daily run, for card payments with a payment.charge_unclear note (written by Takbull and Grow)
 * that are still waiting a day later. The studio is emailed once: to check with its payment
 * provider when the answer was unclear, or, when Takbull said paid but we couldn't save it
 * (charged: true on the note), that the card was charged and isn't charged again. It never charges
 * and never asks a provider anything. Throws when a list or read fails, after trying every one.
 */
export async function tellUnclearCharges(
  service: SupabaseClient,
  now: Date = new Date(),
): Promise<{ looked: number; told: number; failed: number }> {
  const since = new Date(now.getTime() - UNCLEAR_CHARGE_LOOK_BACK_DAYS * 86_400_000).toISOString();
  const settled = new Date(now.getTime() - UNCLEAR_CHARGE_WAIT_MS).toISOString();
  const notes = new Map<string, { tenantId: string; charged: boolean }>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await service
      .from("audit_log")
      .select("tenant_id, entity_id, after_state")
      .eq("action", "payment.charge_unclear")
      .gte("created_at", since)
      .lte("created_at", settled)
      .order("created_at")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Could not list the unclear card payments: ${error.message}`);
    for (const row of data ?? []) {
      if (!row.entity_id || !row.tenant_id) continue;
      const charged = (row.after_state as { charged?: boolean } | null)?.charged === true;
      const seen = notes.get(row.entity_id as string);
      notes.set(row.entity_id as string, { tenantId: row.tenant_id as string, charged: charged || Boolean(seen?.charged) });
    }
    if ((data ?? []).length < PAGE) break;
  }
  let told = 0;
  let failed = 0;
  for (const [paymentId, { tenantId, charged }] of notes) {
    try {
      if (await tellUnclearCharge(service, tenantId, paymentId, charged)) told += 1;
    } catch (err) {
      failed += 1;
      console.error("[unclear-charges] could not tell:", err instanceof Error ? err.message : err, { paymentId });
    }
  }
  if (failed) throw new Error(`Could not tell about ${failed} of ${notes.size} unclear card payments`);
  return { looked: notes.size, told, failed };
}

async function tellUnclearCharge(
  service: SupabaseClient,
  tenantId: string,
  paymentId: string,
  charged: boolean,
): Promise<boolean> {
  const { data: payment, error } = await service
    .from("payments")
    .select("id, person_id, status, total_amount_minor, currency")
    .eq("id", paymentId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw new Error(`Could not read the payment: ${error.message}`);
  // Settled meanwhile (Grow's or Takbull's notice came), or gone: nothing to check.
  if (!payment || payment.status !== "pending") return false;

  const { data: tenant, error: tenantErr } = await service
    .from("tenants")
    .select(`id, name, currency, language_default, primary_color, accent_color, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", tenantId)
    .single();
  if (tenantErr || !tenant) throw new Error(`Could not read the studio: ${tenantErr?.message ?? "not found"}`);
  const row = tenant as unknown as Record<string, unknown>;
  const lang = languageOf(row.language_default as string | null, "he");
  // The client's name for the studio; a failed read is never an email with no name.
  let clientName: string | null = null;
  if (payment.person_id) {
    const { data: person, error: personErr } = await service
      .from("people")
      .select("name")
      .eq("id", payment.person_id as string)
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (personErr) throw new Error(`Could not read the client: ${personErr.message}`);
    clientName = (person?.name as string | null | undefined) ?? null;
  }
  const amount = formatCurrency(
    Number(payment.total_amount_minor ?? 0),
    currencyOf(payment.currency as string | null, row.currency as string | null),
    lang,
  );
  const email = chargeCheckStudioEmail({ lang, clientName, amount, charged });
  let sent = false;
  for (const to of await readTenantAdminNotificationEmails(service, tenantId)) {
    // Once per payment and person. A failed send frees its key, so the next run tries again.
    const result = await sendLoggedAnnouncementOnce(service, {
      tenant: row,
      tenantId,
      to,
      personId: null,
      key: `charge_check_studio:${paymentId}:${to}`,
      templateName: "charge_check_studio",
      subject: email.subject,
      body: email.body,
    });
    if (result === "failed") throw new Error("Could not email the studio about an unclear card payment");
    if (result === "sent") sent = true;
  }
  return sent;
}
