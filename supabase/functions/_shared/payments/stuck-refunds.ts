import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { alreadyRecorded, STALE_REFUND_CLAIM_MS } from "./record-request-key.ts";
import { resolveEnrolmentNotificationRecipient, readTenantAdminNotificationEmails } from "../enrolment-recipient.ts";
import { sendLoggedAnnouncementOnce } from "../logged-announcement.ts";
import { TENANT_SENDER_COLUMNS } from "../notification-from.ts";
import { refundCheckStudioEmail } from "../booking-change.ts";
import { formatCurrency } from "../email-dist/format.js";
import { currencyOf } from "../email-dist/currency.js";
import { languageOf } from "../email-dist/i18n/languages.js";

const PAGE = 500;

/**
 * The daily run, for refunds that stopped before they finished: a claim still "working" long after
 * any Edge Function could run (it crashed, or its outcome couldn't be saved). Whether the money
 * went back is unknown, so the claim becomes "unsure" (never asked again by itself) and the studio
 * is told once to check. It never refunds and never asks a payment provider anything.
 *
 * A refund that did finish (its refund row is there) is marked done and nobody is emailed. Every
 * other one is told about, a late payment's too: its own email may have gone before, and never
 * covers a refund the studio started itself (#1435).
 * Throws when a claim can't be looked at, after trying every one.
 */
export async function tellStuckRefunds(
  service: SupabaseClient,
  now: Date = new Date(),
): Promise<{ looked: number; failed: number }> {
  const before = new Date(now.getTime() - STALE_REFUND_CLAIM_MS).toISOString();
  // Listed in full first: each one handled leaves the list, which would shift later pages.
  const stuck: Array<{ tenant_id: string; request_key: string; original_payment_id: string; by_hand?: boolean }> = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await service
      .from("refund_request_claims")
      .select("tenant_id, request_key, original_payment_id, by_hand")
      .eq("state", "working")
      .lt("created_at", before)
      .order("created_at")
      .order("request_key")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Could not list the unfinished refunds: ${error.message}`);
    stuck.push(...((data ?? []) as typeof stuck));
    if ((data ?? []).length < PAGE) break;
  }
  let failed = 0;
  for (const claim of stuck) {
    try {
      await tellStuckRefund(service, claim, before);
    } catch (err) {
      failed += 1;
      console.error("[stuck-refunds] could not tell:", err instanceof Error ? err.message : err, {
        paymentId: claim.original_payment_id,
      });
    }
  }
  if (failed) throw new Error(`Could not tell about ${failed} of ${stuck.length} unfinished refunds`);
  return { looked: stuck.length, failed };
}

async function tellStuckRefund(
  service: SupabaseClient,
  claim: { tenant_id: string; request_key: string; original_payment_id: string; by_hand?: boolean },
  before: string,
): Promise<void> {
  const tenantId = claim.tenant_id;
  const mark = async (state: "done" | "unsure", paymentId: string | null) => {
    // Only a claim still stuck: one settled meanwhile is left as it is.
    const { error } = await service
      .from("refund_request_claims")
      .update({ state, payment_id: paymentId, updated_at: new Date().toISOString() })
      .eq("tenant_id", tenantId)
      .eq("request_key", claim.request_key)
      .eq("state", "working")
      .lt("created_at", before);
    if (error) throw new Error(`Could not mark the refund: ${error.message}`);
  };

  // It finished, and only its outcome wasn't saved: done, nothing to tell.
  const made = await alreadyRecorded(service, tenantId, claim.request_key);
  if (made) return mark("done", made);

  const { data: payment, error: payErr } = await service
    .from("payments")
    .select("id, person_id, total_amount_minor, currency, provider, provider_payment_ref")
    .eq("id", claim.original_payment_id)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (payErr) throw new Error(`Could not read the payment: ${payErr.message}`);
  if (payment) {
    const { data: tenant, error: tenantErr } = await service
      .from("tenants")
      .select(`id, name, currency, language_default, primary_color, accent_color, ${TENANT_SENDER_COLUMNS}`)
      .eq("id", tenantId)
      .single();
    if (tenantErr || !tenant) throw new Error(`Could not read the studio: ${tenantErr?.message ?? "not found"}`);
    const row = tenant as unknown as Record<string, unknown>;
    const lang = languageOf(row.language_default as string | null, "he");
    const person = payment.person_id
      ? await resolveEnrolmentNotificationRecipient(service, tenantId, payment.person_id as string)
      : null;
    const amount = formatCurrency(
      Number(payment.total_amount_minor ?? 0),
      currencyOf(payment.currency as string | null, row.currency as string | null),
      lang,
    );
    // Money recorded by hand has no payment provider to ask (#1436).
    // Recorded by hand, on any payment (the claim says so), or money that was never with a
    // provider: there is no payment provider to ask.
    const byHand = claim.by_hand === true || payment.provider === "manual" || !payment.provider_payment_ref;
    const email = refundCheckStudioEmail({ lang, clientName: person?.name ?? null, amount, byHand });
    // A failed read of the admins throws: the claim stays stuck and the next run tries again,
    // rather than being marked unsure with nobody told.
    for (const to of await readTenantAdminNotificationEmails(service, tenantId)) {
      // Once per refund and person. A failed send frees its key: the claim stays stuck, and the
      // next run tries again.
      const sent = await sendLoggedAnnouncementOnce(service, {
        tenant: row,
        tenantId,
        to,
        personId: null,
        key: `refund_check_studio:${claim.request_key}:${to}`,
        templateName: "refund_check_studio",
        // Which refund this told about: a late payment's own email then leaves that amount out.
        variables: { refund_key: claim.request_key },
        subject: email.subject,
        body: email.body,
      });
      if (sent === "failed") throw new Error("Could not email the studio about an unfinished refund");
    }
  }
  await mark("unsure", null);
}
