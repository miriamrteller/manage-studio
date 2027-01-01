import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { refundBooking } from "./payments/refund-booking.ts";
import { REFUNDABLE_PAYMENT_STATUSES } from "./payments/refund-payment.ts";
import { resolveEnrolmentNotificationRecipient, resolveTenantAdminNotificationEmails } from "./enrolment-recipient.ts";
import { sendLoggedAnnouncementOnce } from "./logged-announcement.ts";
import { TENANT_SENDER_COLUMNS } from "./notification-from.ts";
import { resolveEmailLanguage } from "./resolve-email-language.ts";
import { bookingWhen, type LatePaymentHappened, latePaymentClientEmail, latePaymentStudioEmail } from "./booking-change.ts";
import { tenantBaseUrl } from "./tenant-url.ts";
import { formatCurrency } from "./email-dist/format.js";
import { currencyOf } from "./email-dist/currency.js";
import { type Language, languageOf } from "./email-dist/i18n/languages.js";
import { packageNameIn } from "./email-dist/bookingTexts.js";

/**
 * A client paid for a booking whose time had gone by then (1 Jan 2027). The payment is always kept
 * on record and the booking is not confirmed.
 *
 * When the payment notice comes in (returnLatePayment), a package with "If they don't pay in time,
 * let the time go" gives the money back by itself, under its claim (refundBooking). Then the
 * studio, and the client when money went back, are told.
 *
 * Every day after (tellLatePayments), nothing is refunded: each late payment that finalise noted
 * is looked at again and whoever wasn't told yet is told, once, from what really happened to the
 * money then. The studio decides and presses Refund itself.
 */

/** The note finalise writes, before anything else, for a paid booking whose time went. */
const LATE_NOTE = "payment_activation_skipped";
const LATE_NOTE_REASONS = ["slot_taken", "time_passed"];
const LATE_REASONS = ["unpaid_released", "slot_taken_on_payment"];

type Ids = { tenantId: string; engagementId: string };

/** At the payment notice: the money goes back by itself when the package lets unpaid times go. */
export async function returnLatePayment(service: SupabaseClient, params: Ids): Promise<void> {
  const booking = await readLateBooking(service, params);
  if (!booking) return;
  // The package's setting now, as the payment comes in: the setting at the time.
  const letsTimeGo = booking.offering?.release_unpaid === true;
  if (letsTimeGo) await refundBooking(service, { ...params, reason: "Paid after the time was let go" });
  await tellLatePayment(service, params, { tried: letsTimeGo });
}

/** How far back the daily run looks. */
export const LATE_PAYMENT_TELL_DAYS = 30;
/** A note this fresh may still be being worked on by its payment notice: left to the next run. */
export const LATE_PAYMENT_SETTLE_MS = 60 * 60_000;
const PAGE = 500;

/**
 * The daily run: every studio's late payments from the last 30 days, each told once. Never refunds
 * and never asks a payment provider anything. Two runs at once send nothing twice (each email's
 * key is claimed first). Throws when it can't read a list, after trying every studio.
 */
export async function tellLatePayments(
  service: SupabaseClient,
  now: Date = new Date(),
): Promise<{ looked: number; failed: number }> {
  const since = new Date(now.getTime() - LATE_PAYMENT_TELL_DAYS * 86_400_000).toISOString();
  const settled = new Date(now.getTime() - LATE_PAYMENT_SETTLE_MS).toISOString();
  let looked = 0;
  let failed = 0;
  const unread: string[] = [];
  for (const tenantId of await allStudios(service)) {
    let notes: string[];
    try {
      notes = await lateNotes(service, tenantId, since, settled);
    } catch (err) {
      unread.push(err instanceof Error ? err.message : String(err));
      continue;
    }
    for (const engagementId of notes) {
      looked += 1;
      try {
        await tellLatePayment(service, { tenantId, engagementId }, { tried: false });
      } catch (err) {
        failed += 1;
        console.error("[late-payment] could not tell:", err instanceof Error ? err.message : err, { engagementId });
      }
    }
  }
  if (unread.length) throw new Error(`Could not list the late payments (${unread.length} studios): ${unread[0]}`);
  return { looked, failed };
}

async function allStudios(service: SupabaseClient): Promise<string[]> {
  const ids: string[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await service
      .from("tenants")
      .select("id")
      .order("created_at")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Could not list the studios: ${error.message}`);
    ids.push(...(data ?? []).map((r) => r.id as string));
    if ((data ?? []).length < PAGE) return ids;
  }
}

/** One studio's late payments, oldest first, in pages that new notes can't shift. */
async function lateNotes(service: SupabaseClient, tenantId: string, since: string, settled: string): Promise<string[]> {
  const found = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await service
      .from("audit_log")
      .select("entity_id")
      .eq("tenant_id", tenantId)
      .eq("action", LATE_NOTE)
      .in("after_state->>reason", LATE_NOTE_REASONS)
      .gte("created_at", since)
      .lte("created_at", settled)
      .order("created_at")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Could not list the late payments: ${error.message}`);
    for (const row of data ?? []) if (row.entity_id) found.add(row.entity_id as string);
    if ((data ?? []).length < PAGE) return [...found];
  }
}

type LateBooking = {
  engagement: Record<string, unknown>;
  offering: { name?: string | null; booking_texts?: unknown; release_unpaid?: boolean | null } | null;
  happened: LatePaymentHappened;
};

/** The booking, if its time really went (one that was kept or brought back is left alone). */
async function readLateBooking(service: SupabaseClient, params: Ids): Promise<LateBooking | null> {
  // A failed read is never "nothing to do": it throws, and nothing is given back or sent.
  const { data: engagement, error: engErr } = await service
    .from("engagements")
    .select("id, person_id, offering_id, booked_starts_at, booked_ends_at, status, cancellation_reason")
    .eq("id", params.engagementId)
    .eq("tenant_id", params.tenantId)
    .maybeSingle();
  if (engErr) throw new Error(`Could not read the paid booking: ${engErr.message}`);
  if (!engagement?.booked_starts_at) return null;
  if (engagement.status !== "cancelled" || !LATE_REASONS.includes(engagement.cancellation_reason as string)) return null;
  const { data: offering, error: offErr } = await service
    .from("offerings")
    .select("name, booking_texts, release_unpaid")
    .eq("id", engagement.offering_id)
    .eq("tenant_id", params.tenantId)
    .maybeSingle();
  if (offErr) throw new Error(`Could not read the paid booking's package: ${offErr.message}`);
  // What happened, as saved when the payment came in.
  let happened: LatePaymentHappened = "clash";
  if (engagement.cancellation_reason === "unpaid_released") {
    const { data: note, error: noteErr } = await service
      .from("audit_log")
      .select("after_state")
      .eq("tenant_id", params.tenantId)
      .eq("action", LATE_NOTE)
      .eq("entity_id", params.engagementId)
      .order("created_at")
      .limit(1)
      .maybeSingle();
    if (noteErr) throw new Error(`Could not read what happened to the booking: ${noteErr.message}`);
    happened = (note?.after_state as { reason?: string } | null)?.reason === "time_passed" ? "passed" : "taken";
  }
  return { engagement, offering, happened };
}

type Money = { paidMinor: number; returnedMinor: number; uncertainMinor: number; keptMinor: number; currency: string | null };

/**
 * What became of the money, from the payments and their refund claims as they are now (never from
 * the package's settings). null: not settled yet (a refund is being made right now), or the studio
 * has already given some back itself, so it knows.
 */
async function moneyNow(service: SupabaseClient, params: Ids): Promise<Money | null> {
  // ok(no-limit): one booking's own payments, a few at most; every one must count.
  const { data: paid, error } = await service
    .from("payments")
    .select("id, total_amount_minor, refund_amount_minor, currency")
    .eq("tenant_id", params.tenantId)
    .eq("engagement_id", params.engagementId)
    .in("status", [...REFUNDABLE_PAYMENT_STATUSES, "refunded"])
    .neq("charge_type", "refund");
  if (error) throw new Error(`Could not read what was paid: ${error.message}`);
  const ids = (paid ?? []).map((r) => r.id as string);
  if (ids.length === 0) return null;
  // A set-up call that came off an OpalSwift plan payment was given back that way (refundBooking).
  // ok(no-limit): at most one row per payment of this one booking (ids above, this studio's own).
  const { data: cameOff, error: cameOffErr } = await service
    .from("platform_payments")
    .select("setup_call_payment_id")
    .in("setup_call_payment_id", ids)
    .eq("status", "succeeded");
  if (cameOffErr) throw new Error(`Could not read the plan payments: ${cameOffErr.message}`);
  const usedForPlan = new Set((cameOff ?? []).map((r) => r.setup_call_payment_id as string));
  // The automatic refund's claim is the payment's own id (refund-booking.ts).
  // ok(no-limit): one claim per key at most (primary key), keys are this booking's payments.
  const { data: claims, error: claimErr } = await service
    .from("refund_request_claims")
    .select("request_key, state")
    .eq("tenant_id", params.tenantId)
    .in("request_key", ids);
  if (claimErr) throw new Error(`Could not read the refund claims: ${claimErr.message}`);
  const claimOf = new Map((claims ?? []).map((c) => [c.request_key as string, c.state as string]));

  const out: Money = { paidMinor: 0, returnedMinor: 0, uncertainMinor: 0, keptMinor: 0, currency: null };
  for (const row of paid ?? []) {
    const id = row.id as string;
    if (usedForPlan.has(id)) continue;
    const total = Number(row.total_amount_minor ?? 0);
    const refunded = Number(row.refund_amount_minor ?? 0);
    const claim = claimOf.get(id);
    out.currency = (row.currency as string | null) ?? out.currency;
    if (claim === "working") return null;
    if (claim === "done") {
      out.paidMinor += total;
      out.returnedMinor += refunded;
      out.keptMinor += Math.max(0, total - refunded);
    } else if (claim === "unsure") {
      out.paidMinor += total;
      out.uncertainMinor += Math.max(0, total - refunded);
    } else if (refunded > 0) {
      // Given back (some or all) by the studio itself: it already knows.
      return null;
    } else {
      out.paidMinor += total;
      out.keptMinor += total;
    }
  }
  return out.paidMinor > 0 ? out : null;
}

/**
 * Tells whoever wasn't told yet, once each (claimed keys): the studio always, the client only when
 * money went back by itself or may have. tried: OpalSwift asked for the money back just now.
 */
async function tellLatePayment(service: SupabaseClient, params: Ids, opts: { tried: boolean }): Promise<void> {
  const booking = await readLateBooking(service, params);
  if (!booking) return;
  const money = await moneyNow(service, params);
  if (!money) return;
  const { engagement, offering, happened } = booking;

  const { data: tenant, error: tenantErr } = await service
    .from("tenants")
    .select(`id, name, currency, language_default, primary_color, accent_color, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", params.tenantId)
    .single();
  if (tenantErr || !tenant) throw new Error(`Could not read the studio: ${tenantErr?.message ?? "not found"}`);
  const row = tenant as unknown as Record<string, unknown> & { subdomain: string; custom_domain?: string | null };
  const pkg = { name: (offering?.name as string | null) ?? "", booking_texts: offering?.booking_texts };
  const starts = engagement.booked_starts_at as string;
  const ends = engagement.booked_ends_at as string;
  const amount = (language: Language) =>
    formatCurrency(money.paidMinor, currencyOf(money.currency, row.currency as string | null), language);
  const checking = money.uncertainMinor > 0;
  const returned = money.returnedMinor > 0 && money.keptMinor === 0 && !checking;

  const recipient = await resolveEnrolmentNotificationRecipient(service, params.tenantId, engagement.person_id as string);
  // When nothing went back by itself the client hears from the studio, which decides what to offer.
  if ((money.returnedMinor > 0 || checking) && recipient?.email) {
    const lang = await resolveEmailLanguage(service, {
      tenantId: params.tenantId,
      personId: recipient.personId,
      tenantDefault: row.language_default as string | null,
    });
    const email = latePaymentClientEmail({
      lang,
      clientName: recipient.name,
      service: packageNameIn(pkg, lang),
      studio: row.name as string,
      when: bookingWhen(starts, ends, lang),
      amount: amount(lang),
      happened,
      returned,
      checking,
      bookUrl: `${tenantBaseUrl(row)}/book`,
    });
    await sendLoggedAnnouncementOnce(service, {
      tenant: row,
      tenantId: params.tenantId,
      to: recipient.email,
      personId: recipient.personId,
      key: `late_payment_returned:${params.engagementId}`,
      templateName: "booking_late_payment",
      subject: email.subject,
      body: email.body,
      language: lang,
      variables: { engagement_id: params.engagementId },
    });
  }

  const studioLang = languageOf(row.language_default as string | null, "he");
  const note = latePaymentStudioEmail({
    lang: studioLang,
    clientName: recipient?.name ?? null,
    service: packageNameIn(pkg, studioLang),
    when: bookingWhen(starts, ends, studioLang),
    amount: amount(studioLang),
    happened,
    money: checking ? "check" : returned ? "returned" : opts.tried ? "yours" : "kept",
  });
  for (const to of await resolveTenantAdminNotificationEmails(service, params.tenantId)) {
    // One key per booking and person, whatever the wording: the studio is told once.
    await sendLoggedAnnouncementOnce(service, {
      tenant: row,
      tenantId: params.tenantId,
      to,
      personId: null,
      key: `late_payment_returned_studio:${params.engagementId}:${to}`,
      templateName: "booking_late_payment_studio",
      subject: note.subject,
      body: note.body,
    });
  }
}
