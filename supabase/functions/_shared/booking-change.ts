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
  /** Cancelled in time at a studio that gives the money back: what went back, or still has to. */
  refund?: { amount: string; returned: boolean } | null;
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
    amount: input.refund?.amount ?? "",
  };
  const body = input.action === "cancelled" && input.refund
    ? (input.refund.returned ? "cancelled_body_refunded" : "cancelled_body_refund_yours")
    : `${input.action}_body`;
  return {
    subject: t(`booking_change.${input.action}_subject`, { client: client || anyone }),
    body: t(`booking_change.${body}`, { ...vars, client: client ? isolateIn(input.lang, client) : anyone }),
  };
}

/**
 * What happened to a paid booking that wasn't confirmed, as saved when its payment came in:
 * let go and then taken by someone else, let go and its time passed, or another booking already
 * had the time.
 */
export type LatePaymentHappened = "taken" | "passed" | "clash";

/** To the client: their payment came after the booking's time went. One line per amount. */
export function latePaymentClientEmail(input: {
  lang: Language;
  clientName: string | null;
  service: string | null;
  studio: string;
  when: string;
  happened: LatePaymentHappened;
  /**
   * returned: went back by itself; checking: may have gone back, and the studio is checking
   * (nothing promised either way); coming: the studio will send it back.
   */
  lines: Array<{ kind: "returned" | "checking" | "coming"; amount: string }>;
  bookUrl: string;
}): EmailText {
  const { lang } = input;
  const t = copyIn(lang);
  const name = firstName(input.clientName);
  const key = { returned: "late_payment_returned", checking: "late_payment_return_checking", coming: "late_payment_return_coming" };
  return {
    subject: t("booking_change.late_payment_subject", { studio: input.studio }),
    body: [
      name ? t("booking_change.greeting_named", { name: isolateIn(lang, name) }) : t("booking_change.greeting"),
      "",
      t(`booking_change.late_payment_body_${input.happened}`, { when: input.when }),
      ...input.lines.map((line) => t(`booking_change.${key[line.kind]}`, { amount: line.amount, studio: isolateIn(lang, input.studio) })),
      "",
      t("booking_change.late_payment_pick", { url: input.bookUrl }),
      "",
      input.studio,
    ].join("\n"),
  };
}

/**
 * To the studio: what happened, then one line for each thing that became of the money, with its
 * own amount:
 *  - returned: it went back by itself;
 *  - yours: OpalSwift asked and it didn't go back, so the studio gives it back;
 *  - check: the provider's answer was unclear, so the studio checks before giving anything back;
 *  - kept: nothing went back by itself; the studio decides.
 */
export function latePaymentStudioEmail(input: {
  lang: Language;
  clientName: string | null;
  service: string | null;
  when: string;
  happened: LatePaymentHappened;
  lines: Array<{ kind: "returned" | "returned_unemailed" | "returned_email_failed" | "yours" | "check" | "check_yours" | "kept"; amount: string }>;
}): EmailText {
  const t = copyIn(input.lang);
  const client = input.clientName?.trim() || "";
  const service = input.service?.trim() ?? "";
  const anyone = t("booking_change.a_client");
  return {
    subject: t("booking_change.late_payment_studio_subject", { client: client || anyone }),
    body: [
      t(`booking_change.late_payment_studio_${input.happened}`, {
        client: client ? isolateIn(input.lang, client) : anyone,
        what: service ? ` (${isolateIn(input.lang, service)})` : "",
      }),
      t("booking_change.late_payment_studio_when", { when: input.when }),
      "",
      // "Kept" after another line is the rest of the money, said as such.
      ...input.lines.map((line) => t(`booking_change.late_payment_studio_${line.kind === "kept" && input.lines.length > 1 ? "kept_rest" : line.kind}`, { amount: line.amount })),
    ].join("\n"),
  };
}

/**
 * To the studio: a refund stopped before it finished (its claim stayed "working"), so whether the
 * money went back is unknown. Sent once by the daily run, which never refunds.
 */
export function refundCheckStudioEmail(input: { lang: Language; clientName: string | null; amount: string; byHand?: boolean }): EmailText {
  const t = copyIn(input.lang);
  const client = input.clientName?.trim() || "";
  const who = client ? isolateIn(input.lang, client) : t("booking_change.a_client");
  return {
    subject: t("refund_check.subject", { client: who }),
    body: t(input.byHand ? "refund_check.body_by_hand" : "refund_check.body", { client: who, amount: input.amount }),
  };
}

/**
 * To the studio: a card payment got no clear answer from the payment provider (or was charged but
 * couldn't be saved: charged), and is still waiting a day later. Sent once by the daily run.
 */
export function chargeCheckStudioEmail(input: { lang: Language; clientName: string | null; amount: string; charged?: boolean }): EmailText {
  const t = copyIn(input.lang);
  const client = input.clientName?.trim() || "";
  const who = client ? isolateIn(input.lang, client) : t("booking_change.a_client");
  return {
    subject: t(input.charged ? "charge_check.subject_charged" : "charge_check.subject", { client: who }),
    body: t(input.charged ? "charge_check.body_charged" : "charge_check.body", { client: who, amount: input.amount }),
  };
}

/** To the client: a code for one free booking ("Let them book again free" in the Diary). */
export function bookAgainFreeEmail(input: {
  lang: Language;
  clientName: string | null;
  service: string;
  studio: string;
  code: string;
  bookUrl: string;
}): EmailText {
  const { lang } = input;
  const t = copyIn(lang);
  const name = firstName(input.clientName);
  return {
    subject: t("booking_change.free_again_subject", { studio: input.studio }),
    body: [
      name ? t("booking_change.greeting_named", { name: isolateIn(lang, name) }) : t("booking_change.greeting"),
      "",
      t("booking_change.free_again_body", { service: isolateIn(lang, input.service), code: isolateLtr(input.code) }),
      "",
      t("booking_change.free_again_button", { url: input.bookUrl }),
      "",
      input.studio,
    ].join("\n"),
  };
}
