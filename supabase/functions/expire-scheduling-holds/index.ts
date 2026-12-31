/**
 * expire-scheduling-holds
 *
 * Invoked by pg_cron every minute (see 003500 migration).
 * Also callable manually as a POST with the cron secret and no body.
 *
 * Responsibilities:
 *   1. Pre-expiry reminder: email the client N minutes before a hold expires
 *      (tenant_scheduling_settings.expiry_reminder_mins). Sent at most once.
 *   2. Expire holds past expires_at and release them. A hold the client already
 *      turned into a booking (engagement linked) is never cancelled for being
 *      unpaid (owner rule: nothing blocks payment): the booking keeps its time
 *      and the client is emailed a link to pay when ready. The studio can still
 *      cancel it herself. The studio can choose otherwise for one package (owner, 29 Dec
 *      2026: offerings.release_unpaid): then the unpaid booking is cancelled, its time is
 *      free again and the client is told. Never when the client says they paid another way
 *      (a payment screenshot, cash), and a card payment that comes just after brings it back.
 *      A booking with nothing to pay (a free code) is confirmed instead.
 *   3. Holds with no booking: optional "slot released" email when the tenant
 *      has reminders enabled.
 *   4. Studio shop: unpaid card orders older than 48 hours give their stock back
 *      (release_stale_shop_orders).
 *   5./6. Payment screenshot reminders at 1, 3 and 7 days: photo orders, and every other
 *      payment page where Bit / bank transfer was on offer (_shared/pay-direct/reminders.ts).
 *   7. Replies to payment emails that couldn't be passed on to the studio yet: try again
 *      (_shared/email-reply/relay.ts).
 *   8. Bookings that took their time, paid or not, go into the studio's Google Calendar
 *      (_shared/sync-waiting-bookings.ts).
 *   9. Once an hour: delete saved import sheets not used for 30 days, and files left with no
 *      sheet behind them (_shared/saved-sheets/cleanup.ts).
 *
 * Security: invoked via pg_cron net.http_post with x-cron-secret header.
 * Refuses every request when CRON_SECRET is not set.
 */

import { studioWordsOf } from "../_shared/email-dist/config/studio-words.js";
import { jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { remindPhotoOrderProofs } from "../_shared/photo-shop/emails.ts";
import { remindClientPaymentProofs } from "../_shared/pay-direct/reminders.ts";
import { retryKeptRelays } from "../_shared/email-reply/relay.ts";
import { retryHeldReceiptCopies } from "../_shared/payments/receipt-copy.ts";
import { cleanUpSavedSheets, savedSheetsCleanupDue } from "../_shared/saved-sheets/cleanup.ts";
import { syncWaitingBookings } from "../_shared/sync-waiting-bookings.ts";
import { rejectUnlessCron } from "../_shared/edge-runtime/cron-auth.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { resolveTenantSender, TENANT_SENDER_COLUMNS, type TenantSenderInput } from "../_shared/notification-from.ts";
import { tenantBaseUrl } from "../_shared/tenant-url.ts";
import { sendHtmlEmail } from "../_shared/email-client.ts";
import { buildEnrolmentPayUrl } from "../_shared/enrolment-pay-url.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { confirmFreeBooking } from "../_shared/confirm-free-booking.ts";
import { letUnpaidTimeGo } from "../_shared/let-unpaid-time-go.ts";
import { resolveEmailLanguage } from "../_shared/resolve-email-language.ts";
import type { Language } from "../_shared/email-dist/i18n/languages.js";
import {
  payLaterHtml,
  payLaterSubject,
  releasedHtml,
  releasedSubject,
  reminderHtml,
  reminderSubject,
} from "../_shared/scheduling-hold-emails.ts";

const BATCH_LIMIT = 200;

interface HoldRow {
  id: string;
  tenant_id: string;
  offering_id: string;
  starts_at: string;
  expires_at: string;
  client_email: string | null;
  client_name: string | null;
  engagement_id: string | null;
  reminder_sent_at: string | null;
}

interface TenantSettings {
  tenant_id: string;
  expiry_reminder_mins: number | null;
}

interface TenantInfo {
  id: string;
  name: string | null;
  /** The field and the studio's own words (studioWordsOf). */
  skin: string | null;
  labels: unknown;
  subdomain: string;
  custom_domain?: string | null;
  contact_email: string;
  from_email: string | null;
  from_email_verified_at: string | null;
  language_default: string | null;
}


Deno.serve(withMonitoring("expire-scheduling-holds", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const denied = rejectUnlessCron(req);
  if (denied) return denied;

  const service = createServiceClient();
  const nowIso = new Date().toISOString();

  let remindersSent = 0;
  let expired = 0;
  let bookingsKept = 0;
  let bookingsLetGo = 0;

  // Collect tenant helpers lazily.
  const settingsCache = new Map<string, TenantSettings>();
  const tenantCache = new Map<string, TenantInfo>();

  async function getSettings(tenantId: string): Promise<TenantSettings | null> {
    if (settingsCache.has(tenantId)) return settingsCache.get(tenantId)!;
    const { data } = await service
      .from("tenant_scheduling_settings")
      .select("tenant_id, expiry_reminder_mins")
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (data) settingsCache.set(tenantId, data as TenantSettings);
    return (data as TenantSettings) ?? null;
  }

  async function getTenant(tenantId: string): Promise<TenantInfo | null> {
    if (tenantCache.has(tenantId)) return tenantCache.get(tenantId)!;
    const { data } = await service
      .from("tenants")
      .select(`id, name, language_default, skin, labels, ${TENANT_SENDER_COLUMNS}`)
      .eq("id", tenantId)
      .maybeSingle();
    if (data) tenantCache.set(tenantId, data as TenantInfo);
    return (data as TenantInfo) ?? null;
  }

  /** The client's own email language: their booking's client record, else found by email. */
  async function holdEmailLanguage(hold: HoldRow, tenant: TenantInfo | null): Promise<Language> {
    let personId: string | null = null;
    if (hold.engagement_id) {
      const { data } = await service.from("engagements").select("person_id").eq("id", hold.engagement_id).maybeSingle();
      personId = (data?.person_id as string | undefined) ?? null;
    }
    return resolveEmailLanguage(service, {
      tenantId: hold.tenant_id,
      personId,
      email: hold.client_email,
      tenantDefault: tenant?.language_default ?? null,
    });
  }

  // 1. Pre-expiry reminders (open, unreminded, not yet expired)
  const { data: upcoming, error: upErr } = await service
    .from("scheduling_holds")
    .select("id, tenant_id, offering_id, starts_at, expires_at, client_email, client_name, engagement_id, reminder_sent_at")
    .is("released_at", null)
    .is("reminder_sent_at", null)
    .gt("expires_at", nowIso)
    .limit(BATCH_LIMIT);

  if (upErr) {
    console.error("[expire-scheduling-holds] upcoming fetch error", upErr);
  } else {
    for (const hold of (upcoming ?? []) as HoldRow[]) {
      // Already a booking: it is kept when the hold ends, so no "expiring" warning.
      if (hold.engagement_id) continue;
      const settings = await getSettings(hold.tenant_id);
      if (!settings?.expiry_reminder_mins || !hold.client_email) continue;
      const msLeft = new Date(hold.expires_at).getTime() - Date.now();
      if (msLeft > settings.expiry_reminder_mins * 60_000) continue;

      const tenant = await getTenant(hold.tenant_id);
      const sender = tenant ? resolveTenantSender(tenant as unknown as TenantSenderInput) : null;
      if (sender) {
        try {
          const lang = await holdEmailLanguage(hold, tenant);
          await sendHtmlEmail({
            to: hold.client_email,
            history: { client: service, tenantId: hold.tenant_id, loggedAs: "booking_hold_expiring" },
            from: sender.from,
            replyTo: sender.replyTo,
            subject: reminderSubject(lang, tenant?.name ?? "", studioWordsOf(tenant)),
            html: reminderHtml(
              lang,
              tenant?.name ?? "",
              hold.client_name,
              hold.starts_at,
              `${tenantBaseUrl(tenant)}/book`,
            ),
          });
          remindersSent++;
        } catch (e) {
          console.error("[expire-scheduling-holds] reminder send failed", hold.id, String(e));
        }
      }
      await service
        .from("scheduling_holds")
        .update({ reminder_sent_at: new Date().toISOString() })
        .eq("id", hold.id);
    }
  }

  // 2. Expire holds past expires_at
  const { data: dueHolds, error: dueErr } = await service
    .from("scheduling_holds")
    .select("id, tenant_id, offering_id, starts_at, expires_at, client_email, client_name, engagement_id, reminder_sent_at")
    .is("released_at", null)
    .lt("expires_at", nowIso)
    .limit(BATCH_LIMIT);

  if (dueErr) {
    console.error("[expire-scheduling-holds] due fetch error", dueErr);
    return internalError("expire-scheduling-holds", dueErr);
  }

  for (const hold of (dueHolds ?? []) as HoldRow[]) {
    // A booking the client made but has not paid yet stays booked: never
    // cancelled for being unpaid. The client gets a link to pay when ready.
    let keptBooking = false;
    if (hold.engagement_id) {
      const { data: eng } = await service
        .from("engagements")
        .select("id, status, payment_received_at, booked_starts_at")
        .eq("id", hold.engagement_id)
        .maybeSingle();
      keptBooking = Boolean(
        eng &&
        eng.status === "pending_payment" &&
        !eng.payment_received_at &&
        eng.booked_starts_at,
      );
    }

    await service
      .from("scheduling_holds")
      .update({ released_at: new Date().toISOString() })
      .eq("id", hold.id)
      .is("released_at", null);
    expired++;

    let letGo = false;
    if (keptBooking) {
      try {
        letGo = await letUnpaidTimeGo(service, { tenantId: hold.tenant_id, engagementId: hold.engagement_id as string });
        // A free code was put on and only the last press is missing: nobody owes anything.
        if (!letGo) {
          const free = await confirmFreeBooking(service, {
            tenantId: hold.tenant_id,
            engagementId: hold.engagement_id as string,
          });
          if (free === "confirmed" || free === "already") continue;
        }
      } catch (e) {
        console.error("[expire-scheduling-holds] unpaid time", hold.id, String(e));
      }
      if (letGo) {
        keptBooking = false;
        bookingsLetGo++;
      }
    }

    if (keptBooking) {
      bookingsKept++;
      const tenant = hold.client_email ? await getTenant(hold.tenant_id) : null;
      const sender = tenant ? resolveTenantSender(tenant as unknown as TenantSenderInput) : null;
      if (tenant && sender && hold.client_email) {
        try {
          const { paymentUrl } = await buildEnrolmentPayUrl(service, {
            appBaseUrl: tenantBaseUrl(tenant),
            engagementId: hold.engagement_id as string,
            tenantId: hold.tenant_id,
            recipientEmail: hold.client_email,
          });
          const lang = await holdEmailLanguage(hold, tenant);
          await sendHtmlEmail({
            to: hold.client_email,
            history: { client: service, tenantId: hold.tenant_id, loggedAs: "booking_pay_later", variables: { engagement_id: hold.engagement_id } },
            from: sender.from,
            replyTo: sender.replyTo,
            subject: payLaterSubject(lang),
            html: payLaterHtml(lang, tenant.name ?? "", hold.client_name, hold.starts_at, paymentUrl),
          });
        } catch (e) {
          console.error("[expire-scheduling-holds] pay-later send failed", hold.id, String(e));
        }
      }
      continue;
    }

    // Optional slot-released email (tenant opted into reminders)
    const settings = await getSettings(hold.tenant_id);
    if ((settings?.expiry_reminder_mins || letGo) && hold.client_email) {
      const tenant = await getTenant(hold.tenant_id);
      const releasedSender = tenant ? resolveTenantSender(tenant as unknown as TenantSenderInput) : null;
      if (tenant && releasedSender) {
        try {
          const lang = await holdEmailLanguage(hold, tenant);
          await sendHtmlEmail({
            to: hold.client_email,
            history: { client: service, tenantId: hold.tenant_id, loggedAs: "booking_hold_released" },
            from: releasedSender.from,
            replyTo: releasedSender.replyTo,
            subject: releasedSubject(lang, tenant.name ?? "", studioWordsOf(tenant)),
            html: releasedHtml(lang, tenant.name ?? "", hold.client_name, hold.starts_at, `${tenantBaseUrl(tenant)}/book`),
          });
        } catch (e) {
          console.error("[expire-scheduling-holds] released send failed", hold.id, String(e));
        }
      }
    }
  }

  // 4. Studio shop: card orders still unpaid after 48 hours give their stock back
  //    (owner, 22 Nov 2026). "Pay the studio directly" orders are left for the studio.
  let shopOrdersReleased = 0;
  const { data: released, error: releaseError } = await service.rpc("release_stale_shop_orders");
  if (releaseError) console.error("[expire-scheduling-holds] shop orders release failed", releaseError.message);
  else shopOrdersReleased = (released as number | null) ?? 0;

  // 5. Photo orders paid by Bit / bank transfer with no payment screenshot yet: remind the
  //    client at 1, 3 and 7 days (owner, 22 Nov 2026). Never cancels the order.
  let proofRemindersSent = 0;
  try {
    proofRemindersSent = await remindPhotoOrderProofs(service);
  } catch (e) {
    console.error("[expire-scheduling-holds] payment screenshot reminders failed", String(e));
  }

  // 6. Every other payment page (/pay links, class and booking enrolments) where Bit or bank
  //    transfer was on offer and no screenshot came yet: the same 1, 3 and 7-day reminders
  //    (owner, 23 Nov 2026). Never cancels anything.
  try {
    proofRemindersSent += await remindClientPaymentProofs(service);
  } catch (e) {
    console.error("[expire-scheduling-holds] client payment screenshot reminders failed", String(e));
  }

  // 7. Replies to payment emails that couldn't reach the studio's inbox yet (owner, 24 Dec 2026).
  let repliesPassedOn = 0;
  try {
    repliesPassedOn = await retryKeptRelays(service);
  } catch (e) {
    console.error("[expire-scheduling-holds] passing on kept replies failed", String(e));
  }

  // 7b. Receipt copies that came before their payment's number (owner, 26 Dec 2026).
  let receiptCopiesPlaced = 0;
  try {
    receiptCopiesPlaced = await retryHeldReceiptCopies(service);
  } catch (e) {
    console.error("[expire-scheduling-holds] placing kept receipt copies failed", String(e));
  }

  // 8. Bookings that took their time but aren't in the studio's Google Calendar yet, paid or not
  //    (owner, 24 Dec 2026). Every 5 minutes, so a booking Google refuses isn't tried every minute.
  let calendarSynced = 0;
  let calendarRemoved = 0;
  if (new Date().getUTCMinutes() % 5 === 0) {
    const calendar = await syncWaitingBookings(service);
    calendarSynced = calendar.synced;
    calendarRemoved = calendar.removed;
  }

  // 9. Saved import sheets (owner, 24 Dec 2026): kept 30 days after last use, then deleted.
  let savedSheetsRemoved = 0;
  if (savedSheetsCleanupDue(new Date())) {
    try {
      const removed = await cleanUpSavedSheets(service);
      savedSheetsRemoved = removed.sheets;
    } catch (e) {
      console.error("[expire-scheduling-holds] saved sheets clean-up failed", String(e));
    }
  }

  return jsonResponse({
    ok: true, remindersSent, expired, bookingsKept, bookingsLetGo, shopOrdersReleased, proofRemindersSent, repliesPassedOn, receiptCopiesPlaced,
    calendarSynced, calendarRemoved, savedSheetsRemoved,
  });
}));
