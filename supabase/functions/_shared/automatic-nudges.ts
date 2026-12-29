/**
 * Two automatic emails the blog articles promise (owner, 23 Dec 2026), sent by run-shoot-emails
 * every hour (no new Edge Function). Rules and numbers: packages/shared/src/automaticNudges.ts.
 *
 *   appointment_reminder  the day before an appointment booked online, with the time, the place
 *                         and a "Change or cancel" button to the client's own page.
 *   quote_nudge           once, a week after a quote nobody has approved or declined, while it
 *                         is still valid.
 *
 * Each is claimed once in automatic_email_log (claim_automatic_email), can be switched off in
 * Notifications › Automatic emails, and uses the studio's own words when it saved some
 * (tenants.email_texts), else our standard words. Both reach a studio on its release day.
 */
import { studioWordsOf } from "./email-dist/config/studio-words.js";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import {
  AUTOMATIC_EMAIL_TENANT_COLUMNS,
  type AutomaticEmailOutcome,
  type AutomaticEmailTenant,
  sendAutomaticEmail,
} from "./photographer-emails/send.ts";
import { formatCalendarDate, formatInstantDate, formatInstantTime } from "./photographer-emails/format.ts";
import { isSafeLink } from "./photographer-emails/variables.ts";
import { resolveEmailLanguage } from "./resolve-email-language.ts";
import { tenantBaseUrl } from "./tenant-url.ts";
import { clientSignInUrlFor } from "./client-login.ts";
import { bookingPageUrl } from "./booking-page-link.ts";
import { isEarlyTenant } from "./ideas/flow.ts";
import { isReleaseIdFor } from "./email-dist/releases.js";
import { studioDate } from "./email-dist/studioTime.js";
import { formatCurrency } from "./email-dist/format.js";
import { currencyOf } from "./email-dist/currency.js";
import { copy } from "./email-dist/i18n/copy.js";
import { EMAIL_TEMPLATE_NAMES, getStudioEmailStrings } from "./email-dist/i18n/email.js";
import { ownWordsFor } from "./email-dist/emailTexts.js";
import { standardEmailWords } from "./email-dist/leadShare.js";
import type { Language } from "./email-dist/i18n/languages.js";
import {
  APPOINTMENT_REMINDER_DAYS_BEFORE,
  APPOINTMENT_REMINDER_KEY,
  QUOTE_NUDGE_AFTER_DAYS,
  QUOTE_NUDGE_KEY,
  QUOTE_NUDGE_WINDOW_DAYS,
} from "./email-dist/automaticNudges.js";

type Service = SupabaseClient;
export type NudgeCounts = Record<AutomaticEmailOutcome | "invalid" | "not_yet", number>;

interface NudgeTenant extends AutomaticEmailTenant {
  early_features: boolean | null;
  email_texts: unknown;
}

/** Row of list_due_appointment_reminders(). */
export interface DueAppointmentReminder {
  tenant_id: string;
  engagement_id: string;
  person_id: string;
  recipient_person_id: string;
  recipient_email: string;
  recipient_name: string | null;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  offering_name: string | null;
  /** The video call, shown as the place. */
  video_link?: string | null;
}

/** Row of list_due_quote_nudges(). */
export interface DueQuoteNudge {
  tenant_id: string;
  quote_id: string;
  public_token: string;
  recipient_email: string;
  recipient_name: string | null;
  total_minor: number;
  currency: string | null;
  valid_until: string | null;
  shoot_date: string | null;
}

function emptyCounts(): NudgeCounts {
  return { sent: 0, skipped: 0, failed: 0, invalid: 0, not_yet: 0 };
}

async function loadTenants(service: Service, ids: string[]): Promise<Map<string, NudgeTenant>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await service
    .from("tenants")
    .select(`${AUTOMATIC_EMAIL_TENANT_COLUMNS}, early_features`)
    .in("id", [...new Set(ids)]);
  if (error) throw new Error(`tenants: ${error.message}`);
  return new Map(((data ?? []) as unknown as NudgeTenant[]).map((t) => [t.id, t]));
}

/** The studio's words for this email in this language, else our standard words. */
export function nudgeWords(
  tenant: { name: string; email_texts: unknown; skin?: string | null; labels?: unknown },
  key: typeof APPOINTMENT_REMINDER_KEY | typeof QUOTE_NUDGE_KEY,
  language: Language,
): { message: string; signoff: string } {
  const own = ownWordsFor(tenant.email_texts, key, language);
  return {
    message: own.message || standardEmailWords(key, tenant.name, studioWordsOf(tenant)).message[language],
    signoff: own.signoff,
  };
}

/** The shell's own string (shoot_reminder / quote_sent, in the studio's wording). */
function shellString(language: Language, template: string, skin: string | null | undefined, name: string): string {
  const strings = getStudioEmailStrings(language, template as never, skin ?? null);
  const value = strings[name];
  return typeof value === "string" ? value : "";
}

/** Template variables for the appointment reminder (drawn with the shoot reminder's shell). */
export function appointmentReminderVariables(
  row: DueAppointmentReminder,
  language: Language,
  signIn: { url: string; body: string; cta: string; before: string } | null,
): Record<string, string> {
  return {
    recipientName: row.recipient_name?.trim() || copy(language, "recipient_fallback.there"),
    shootDate: formatInstantDate(row.starts_at, language),
    shootTime: formatInstantTime(row.starts_at, language),
    location: [row.location?.trim(), row.video_link?.trim()].filter(Boolean).join(" · ") || "—",
    ...(signIn && isSafeLink(signIn.url)
      ? { signInUrl: signIn.url, signInBody: signIn.body, signInCta: signIn.cta, signInBefore: signIn.before }
      : {}),
  };
}

/** Template variables for the quote nudge (drawn with the quote email's shell). */
export function quoteNudgeVariables(row: DueQuoteNudge, language: Language, quoteUrl: string): Record<string, string> {
  return {
    recipientName: row.recipient_name?.trim() || copy(language, "recipient_fallback.there"),
    quoteUrl,
    totalFormatted: formatCurrency(row.total_minor, currencyOf(row.currency), language),
    validUntil: formatCalendarDate(row.valid_until, language),
    shootDate: formatCalendarDate(row.shoot_date, language),
  };
}

export async function runAppointmentReminders(service: Service, now = new Date()): Promise<NudgeCounts> {
  const counts = emptyCounts();
  const { data, error } = await service.rpc("list_due_appointment_reminders", {
    p_now: now.toISOString(),
    p_days_before: APPOINTMENT_REMINDER_DAYS_BEFORE,
  });
  if (error) throw new Error(`list_due_appointment_reminders: ${error.message}`);
  const rows = (data ?? []) as DueAppointmentReminder[];
  const tenants = await loadTenants(service, rows.map((r) => r.tenant_id));
  const today = studioDate(now);

  for (const row of rows) {
    const tenant = tenants.get(row.tenant_id);
    if (!tenant) {
      counts.invalid += 1;
      continue;
    }
    if (!isReleaseIdFor(APPOINTMENT_REMINDER_KEY, today, isEarlyTenant(tenant))) {
      counts.not_yet += 1;
      continue;
    }
    try {
      const language = await resolveEmailLanguage(service, {
        tenantId: row.tenant_id,
        personId: row.recipient_person_id,
        tenantDefault: tenant.language_default,
      });
      const baseUrl = tenantBaseUrl(tenant);
      // "Change or cancel": signs the client straight into their own page. Any failure: no button.
      const signInUrl = await clientSignInUrlFor(service, {
        tenantId: tenant.id,
        email: row.recipient_email,
        engagementId: row.engagement_id,
        tenantBase: baseUrl,
      }).catch(() => null) ??
        // The email has a login at another studio: the booking's own page, with no sign-in.
        await bookingPageUrl(service, {
          tenantBase: baseUrl,
          tenantId: tenant.id,
          engagementId: row.engagement_id,
          email: row.recipient_email,
          endsAt: row.ends_at ?? row.starts_at,
        });
      const signIn = signInUrl
        ? {
          url: signInUrl,
          body: copy(language, "appointment_reminder.sign_in_body"),
          cta: copy(language, "appointment_reminder.sign_in_cta"),
          before: shellString(language, EMAIL_TEMPLATE_NAMES.SHOOT_REMINDER, tenant.skin, "closing"),
        }
        : null;
      const outcome = await sendAutomaticEmail(service, {
        tenant,
        key: APPOINTMENT_REMINDER_KEY,
        template: "shoot_reminder",
        subject: copy(language, "appointment_reminder.subject", { studio: tenant.name }, studioWordsOf(tenant)),
        words: nudgeWords(tenant, APPOINTMENT_REMINDER_KEY, language),
        engagementId: row.engagement_id,
        to: row.recipient_email,
        language,
        variables: appointmentReminderVariables(row, language, signIn),
      });
      counts[outcome] += 1;
    } catch (sendError) {
      console.error(`[appointment-reminder] ${row.engagement_id}:`, sendError);
      counts.failed += 1;
    }
  }
  return counts;
}

export async function runQuoteNudges(service: Service, now = new Date()): Promise<NudgeCounts> {
  const counts = emptyCounts();
  const { data, error } = await service.rpc("list_due_quote_nudges", {
    p_now: now.toISOString(),
    p_after_days: QUOTE_NUDGE_AFTER_DAYS,
    p_window_days: QUOTE_NUDGE_WINDOW_DAYS,
  });
  if (error) throw new Error(`list_due_quote_nudges: ${error.message}`);
  const rows = (data ?? []) as DueQuoteNudge[];
  const tenants = await loadTenants(service, rows.map((r) => r.tenant_id));
  const today = studioDate(now);

  for (const row of rows) {
    const tenant = tenants.get(row.tenant_id);
    if (!tenant || !row.public_token) {
      counts.invalid += 1;
      continue;
    }
    if (!isReleaseIdFor(QUOTE_NUDGE_KEY, today, isEarlyTenant(tenant))) {
      counts.not_yet += 1;
      continue;
    }
    try {
      const language = await resolveEmailLanguage(service, {
        tenantId: row.tenant_id,
        email: row.recipient_email,
        tenantDefault: tenant.language_default,
      });
      const quoteUrl = `${tenantBaseUrl(tenant)}/quote/${row.public_token}`;
      const outcome = await sendAutomaticEmail(service, {
        tenant,
        key: QUOTE_NUDGE_KEY,
        template: "quote_sent",
        subject: copy(language, "quote_nudge.subject", { studio: tenant.name }),
        words: nudgeWords(tenant, QUOTE_NUDGE_KEY, language),
        quoteId: row.quote_id,
        to: row.recipient_email,
        language,
        variables: quoteNudgeVariables(row, language, quoteUrl),
      });
      counts[outcome] += 1;
    } catch (sendError) {
      console.error(`[quote-nudge] ${row.quote_id}:`, sendError);
      counts.failed += 1;
    }
  }
  return counts;
}
