/**
 * Emails for a moved or cancelled booking (owner, 21 Dec 2026). Pure, no I/O: the move and the
 * cancel themselves are in functions/change-booking.
 *
 * - Studio moves a booking: the client may get an email in their own language with the old and
 *   new time. The studio's own words replace "Any questions? ..." (key booking_moved).
 * - Client moves or cancels online: the studio gets a short note in the studio's language.
 */
import type { StudioWords } from "./email-dist/config/studio-words.js";
import { isolateIn, isolateLtr } from "./bidi.ts";
import { copyIn } from "./email-dist/i18n/copy.js";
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
  /** What the studio calls an appointment. */
  studioWords?: StudioWords;
}): EmailText {
  const { lang } = input;
  const t = copyIn(lang, input.studioWords);
  const own = input.words?.message[lang]?.trim();
  const signoff = input.words?.signoff[lang]?.trim();
  const end = signoff ? [signoff, "", input.studio] : [input.studio];
  const name = firstName(input.clientName);
  const service = input.service?.trim() ?? "";
  const lines = [name ? t("booking_change.greeting_named", { name: isolateIn(lang, name) }) : t("booking_change.greeting"), ""];
  lines.push(service ? t("booking_change.changed_service", { service: isolateIn(lang, service) }) : t("booking_change.changed"));
  lines.push(t("booking_change.new_time", { when: input.newWhen }), t("booking_change.instead_of", { when: input.oldWhen }));
  if (input.location) lines.push(t("booking_change.where", { where: isolateIn(lang, input.location) }));
  lines.push("", own || t("booking_change.questions"), "", ...end);
  return {
    subject: service ? t("booking_change.subject_service", { service }) : t("booking_change.subject"),
    body: lines.join("\n"),
  };
}

/** The studio's note when a client moves or cancels online. */
export function bookingChangedStudioEmail(input: {
  lang: Language;
  action: "moved" | "cancelled";
  clientName: string | null;
  service: string | null;
  oldWhen: string;
  newWhen?: string | null;
  /** What the studio calls an appointment. */
  studioWords?: StudioWords;
}): EmailText {
  const t = copyIn(input.lang, input.studioWords);
  const client = input.clientName?.trim() ?? "";
  const service = input.service?.trim() ?? "";
  const anyone = t("booking_change.a_client");
  const vars = {
    what: service ? ` (${isolateIn(input.lang, service)})` : "",
    when: input.oldWhen,
    new: input.newWhen ?? "",
  };
  return {
    subject: t(`booking_change.${input.action}_subject`, { client: client || anyone }),
    body: t(`booking_change.${input.action}_body`, { ...vars, client: client ? isolateIn(input.lang, client) : anyone }),
  };
}
