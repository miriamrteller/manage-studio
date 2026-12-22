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
 *      cancel it herself.
 *   3. Holds with no booking: optional "slot released" email when the tenant
 *      has reminders enabled.
 *   4. Studio shop: unpaid card orders older than 48 hours give their stock back
 *      (release_stale_shop_orders).
 *   5./6. Payment screenshot reminders at 1, 3 and 7 days: photo orders, and every other
 *      payment page where Bit / bank transfer was on offer (_shared/pay-direct/reminders.ts).
 *
 * Security: invoked via pg_cron net.http_post with x-cron-secret header.
 * Refuses every request when CRON_SECRET is not set.
 */

import { jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { remindPhotoOrderProofs } from "../_shared/photo-shop/emails.ts";
import { remindClientPaymentProofs } from "../_shared/pay-direct/reminders.ts";
import { rejectUnlessCron } from "../_shared/edge-runtime/cron-auth.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { resolveTenantSender, TENANT_SENDER_COLUMNS, type TenantSenderInput } from "../_shared/notification-from.ts";
import { tenantBaseUrl } from "../_shared/tenant-url.ts";
import { sendHtmlEmail } from "../_shared/email-client.ts";
import { buildEnrolmentPayUrl } from "../_shared/enrolment-pay-url.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { resolveEmailLanguage } from "../_shared/resolve-email-language.ts";
import { localeFor } from "../_shared/email-dist/format.js";
import { STUDIO_TIME_ZONE } from "../_shared/email-dist/studioTime.js";
import type { Language } from "../_shared/email-dist/i18n/languages.js";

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
  subdomain: string;
  custom_domain?: string | null;
  contact_email: string;
  from_email: string | null;
  from_email_verified_at: string | null;
  language_default: string | null;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** "Hello Dana," / "שלום דנה," — or a plain hello when the name is not known. */
function greeting(he: boolean, name: string | null | undefined): string {
  const n = (name ?? "").trim().split(/\s+/)[0] ?? "";
  return he ? (n ? `שלום ${escapeHtml(n)},` : "שלום,") : (n ? `Hello ${escapeHtml(n)},` : "Hello,");
}

/** Every hold email may reach someone who already paid, or by mistake (owner, 22 Dec 2026). */
function mistakeLine(he: boolean): string {
  return he
    ? "כבר שילמתם? תודה רבה, ואפשר להתעלם מהמייל הזה. נראה לכם שהוא הגיע בטעות? פשוט השיבו למייל ונסדר את זה."
    : "Already paid? Thank you, and please ignore this email. If you think it reached you by mistake, just reply and we'll sort it out.";
}

function holdEmail(he: boolean, schoolName: string, name: string | null | undefined, body: string, cta: string, url: string): string {
  return `<div dir="${he ? "rtl" : "ltr"}"><h2>${escapeHtml(schoolName)}</h2><p>${greeting(he, name)}</p><p>${body}</p>` +
    `<p><a href="${escapeHtml(url)}">${cta}</a></p><p style="color:#6b7280;font-size:14px">${mistakeLine(he)}</p></div>`;
}

function whenText(lang: string, startsAt: string): string {
  return escapeHtml(new Date(startsAt).toLocaleString(localeFor(lang), { timeZone: STUDIO_TIME_ZONE }));
}

function reminderHtml(lang: string, schoolName: string, name: string | null | undefined, startsAt: string, bookUrl: string): string {
  const he = lang !== "en";
  const when = whenText(lang, startsAt);
  return holdEmail(
    he,
    schoolName,
    name,
    he
      ? `שמרנו לכם את ${when}. כדי שהשעה תישאר שלכם, אפשר להשלים את ההזמנה בקישור למטה.`
      : `We're holding ${when} for you. To keep it, please finish booking with the link below.`,
    he ? "להשלמת ההזמנה" : "Finish booking",
    bookUrl,
  );
}

function payLaterHtml(lang: string, schoolName: string, name: string | null | undefined, startsAt: string, payUrl: string): string {
  const he = lang !== "en";
  const when = whenText(lang, startsAt);
  return holdEmail(
    he,
    schoolName,
    name,
    he
      ? `ההזמנה שלכם (${when}) שמורה. אפשר לשלם מתי שנוח לכם בקישור הזה.`
      : `Your booking (${when}) is saved. You can pay whenever suits you with this link.`,
    he ? "לתשלום" : "Pay now",
    payUrl,
  );
}

function releasedHtml(lang: string, schoolName: string, name: string | null | undefined, startsAt: string, bookUrl: string): string {
  const he = lang !== "en";
  const when = whenText(lang, startsAt);
  return holdEmail(
    he,
    schoolName,
    name,
    he
      ? `שמרנו לכם את ${when}, אבל התשלום לא הגיע, אז השעה התפנתה. אפשר להזמין שוב מתי שנוח לכם.`
      : `We held ${when} for you, but the payment didn't come through, so the time is free again. You're welcome to book again whenever suits you.`,
    he ? "להזמנה חדשה" : "Book again",
    bookUrl,
  );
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
      .select(`id, name, language_default, ${TENANT_SENDER_COLUMNS}`)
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
            from: sender.from,
            replyTo: sender.replyTo,
            subject: (lang !== "en")
              ? `שמרנו לכם את התור ב${tenant?.name ?? ""}`
              : `We're holding your time at ${tenant?.name ?? ""}`,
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
            from: sender.from,
            replyTo: sender.replyTo,
            subject: (lang !== "en")
              ? "ההזמנה שלכם שמורה"
              : "Your booking is saved",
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
    if (settings?.expiry_reminder_mins && hold.client_email) {
      const tenant = await getTenant(hold.tenant_id);
      const releasedSender = tenant ? resolveTenantSender(tenant as unknown as TenantSenderInput) : null;
      if (tenant && releasedSender) {
        try {
          const lang = await holdEmailLanguage(hold, tenant);
          await sendHtmlEmail({
            to: hold.client_email,
            from: releasedSender.from,
            replyTo: releasedSender.replyTo,
            subject: (lang !== "en")
              ? `לגבי התור שלכם ב${tenant.name ?? ""}`
              : `About your time at ${tenant.name ?? ""}`,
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

  return jsonResponse({ ok: true, remindersSent, expired, bookingsKept, shopOrdersReleased, proofRemindersSent });
}));
