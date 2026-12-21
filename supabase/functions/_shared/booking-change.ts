/**
 * Emails for a moved or cancelled booking (owner, 21 Dec 2026). Pure, no I/O: the move and the
 * cancel themselves are in functions/change-booking.
 *
 * - Studio moves a booking: the client may get an email in their own language with the old and
 *   new time. The studio's own words replace "Any questions? ..." (key booking_moved).
 * - Client moves or cancels online: the studio gets a short note in the studio's language.
 */
import { isolate, isolateLtr } from "./bidi.ts";
import { localeFor } from "./email-dist/format.js";
import { STUDIO_TIME_ZONE } from "./email-dist/studioTime.js";
import type { Language } from "./email-dist/i18n/languages.js";

export interface EmailText {
  subject: string;
  body: string;
}

/** "Tuesday 5 January 2027, 10:00–11:00" in the studio's time zone. */
export function bookingWhen(startsAt: string, endsAt: string, lang: Language): string {
  const locale = localeFor(lang);
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  const date = start.toLocaleDateString(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: STUDIO_TIME_ZONE,
  });
  const time: Intl.DateTimeFormatOptions = {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    hourCycle: "h23",
    timeZone: STUDIO_TIME_ZONE,
  };
  return `${date}, ${isolateLtr(`${start.toLocaleTimeString(locale, time)}–${end.toLocaleTimeString(locale, time)}`)}`;
}

function firstName(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

/** The client's email when the studio moves their booking. */
export function bookingMovedClientEmail(input: {
  lang: Language;
  clientName: string | null;
  service: string | null;
  studio: string;
  oldWhen: string;
  newWhen: string;
  location: string | null;
  /** The studio's own words in each language (owner, 17 Dec 2026). */
  words?: { message: { en: string; he: string }; signoff: { en: string; he: string } } | null;
}): EmailText {
  const { lang } = input;
  const own = input.words?.message[lang]?.trim();
  const signoff = input.words?.signoff[lang]?.trim();
  const end = signoff ? [signoff, "", input.studio] : [input.studio];
  const name = firstName(input.clientName);
  const service = input.service?.trim() ?? "";
  if (lang === "he") {
    const lines = [name ? `שלום ${isolate(name)},` : "שלום,", ""];
    lines.push(service ? `המועד של ${isolate(service)} השתנה.` : "מועד התור השתנה.");
    lines.push(`המועד החדש: ${input.newWhen}`, `במקום: ${input.oldWhen}`);
    if (input.location) lines.push(`איפה: ${isolate(input.location)}`);
    lines.push("", own || "יש שאלות? אפשר פשוט להשיב למייל הזה.", "", ...end);
    return { subject: service ? `מועד חדש: ${service}` : "מועד חדש לתור שלך", body: lines.join("\n") };
  }
  const lines = [name ? `Hi ${name},` : "Hi,", ""];
  lines.push(service ? `The time of your ${service} has changed.` : "The time of your booking has changed.");
  lines.push(`New time: ${input.newWhen}`, `Instead of: ${input.oldWhen}`);
  if (input.location) lines.push(`Where: ${input.location}`);
  lines.push("", own || "Any questions? Just reply to this email.", "", ...end);
  return { subject: service ? `New time: ${service}` : "New time for your booking", body: lines.join("\n") };
}

/** The studio's note when a client moves or cancels online. */
export function bookingChangedStudioEmail(input: {
  lang: Language;
  action: "moved" | "cancelled";
  clientName: string | null;
  service: string | null;
  oldWhen: string;
  newWhen?: string | null;
}): EmailText {
  const client = input.clientName?.trim() ?? "";
  const service = input.service?.trim() ?? "";
  if (input.lang === "he") {
    const who = client ? isolate(client) : "לקוח/ה";
    const what = service ? ` (${isolate(service)})` : "";
    if (input.action === "cancelled") {
      return {
        subject: `${client || "לקוח/ה"} ביטל/ה תור`,
        body: [`${who} ביטל/ה את התור${what}.`, `המועד שבוטל: ${input.oldWhen}`, "", "התשלום לא השתנה. אם צריך החזר, אפשר לעשות אותו מהתשלום."].join("\n"),
      };
    }
    return {
      subject: `${client || "לקוח/ה"} הזיז/ה תור`,
      body: [`${who} הזיז/ה את התור${what}.`, `המועד החדש: ${input.newWhen ?? ""}`, `במקום: ${input.oldWhen}`].join("\n"),
    };
  }
  const who = client || "A client";
  const what = service ? ` (${service})` : "";
  if (input.action === "cancelled") {
    return {
      subject: `${who} cancelled a booking`,
      body: [`${who} cancelled their booking${what}.`, `Cancelled time: ${input.oldWhen}`, "", "The payment has not changed. If a refund is due, you can give it from the payment."].join("\n"),
    };
  }
  return {
    subject: `${who} moved a booking`,
    body: [`${who} moved their booking${what}.`, `New time: ${input.newWhen ?? ""}`, `Instead of: ${input.oldWhen}`].join("\n"),
  };
}
