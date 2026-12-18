/**
 * Moving students to another class (owner, 15 Dec 2026). Pure, no I/O: the
 * rules and the parents' email. The move itself is in functions/move-students.
 *
 * - The enrolment moves as it is: payments, payment plan and discounts stay.
 * - A monthly plan keeps the price it had: when the new class costs a different
 *   amount and the student has no amount of their own, their old monthly amount
 *   becomes their own amount (billing_schedules.amount_minor).
 * - Past attendance stays with the old class.
 * - The parents' email is English then Hebrew, like every class email (2 Dec 2026).
 */
import { bilingualEmail, type EmailText } from "./bilingual-email.ts";
import { formatClassTime } from "./class-reminders.ts";
import { isolate } from "./bidi.ts";
import type { Language } from "./email-dist/i18n/languages.js";

/** Enrolments in these states can be moved (not cancelled or withdrawn). */
export const MOVABLE_STATUSES = ["active", "pending_payment", "pending_waiver", "admin_review", "pending_offer"] as const;

/**
 * The monthly amount to keep after a move, or null when nothing needs saving:
 * the student already has their own amount, or both classes cost the same.
 */
export function keptMonthlyAmount(input: {
  oldClassPriceMinor: number | null | undefined;
  newClassPriceMinor: number | null | undefined;
  studentAmountMinor: number | null | undefined;
  discountMinor: number | null | undefined;
}): number | null {
  if (input.studentAmountMinor != null && input.studentAmountMinor > 0) return null;
  const oldPrice = input.oldClassPriceMinor ?? 0;
  const newPrice = input.newClassPriceMinor ?? 0;
  if (oldPrice === newPrice) return null;
  const discount = input.discountMinor != null && input.discountMinor > 0 ? input.discountMinor : 0;
  const kept = Math.max(0, oldPrice - discount);
  // amount_minor must be above zero; a free month stays on the class price.
  return kept > 0 ? kept : null;
}

export interface MoveClass {
  name: string;
  day_of_week: number | null;
  start_time: string | null;
  location: string | null;
}

const DAYS = {
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  he: ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"],
};

/** "Tuesday at 5:00" / "יום שלישי ב-17:00", or "" with no fixed day. */
export function whenText(c: MoveClass, lang: Language): string {
  const day = c.day_of_week != null ? DAYS[lang][c.day_of_week] : null;
  const time = c.start_time ? formatClassTime(c.start_time, lang) : null;
  if (lang === "he") {
    if (day && time) return `יום ${day} ב-${time}`;
    if (day) return `יום ${day}`;
    return time ?? "";
  }
  if (day && time) return `${day} at ${time}`;
  return day ?? time ?? "";
}

function firstName(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

/** The studio's own words in each language (owner, 17 Dec 2026). */
export interface MoveWords {
  message: { en: string; he: string };
  signoff: { en: string; he: string };
}

function oneLanguage(
  lang: Language,
  input: { parentName: string | null; studentName: string | null; from: MoveClass; to: MoveClass; studio: string; words?: MoveWords | null },
): EmailText {
  // Their words replace "Any questions? ..."; the classes, day, place and payments line stay.
  const own = input.words?.message[lang]?.trim();
  const signoff = input.words?.signoff[lang]?.trim();
  const end = signoff ? [signoff, "", input.studio] : [input.studio];
  const parent = firstName(input.parentName);
  const who = firstName(input.studentName);
  const when = whenText(input.to, lang);
  const lines: string[] = [];
  if (lang === "he") {
    lines.push(parent ? `שלום ${isolate(parent)},` : "שלום,", "");
    lines.push(
      who
        ? `ההרשמה של ${isolate(who)} עוברת מהחוג ${isolate(input.from.name)} לחוג ${isolate(input.to.name)}.`
        : `ההרשמה עוברת מהחוג ${isolate(input.from.name)} לחוג ${isolate(input.to.name)}.`,
    );
    if (when) lines.push(`מהשיעור הבא: ${when}.`);
    if (input.to.location) lines.push(`איפה: ${isolate(input.to.location)}`);
    lines.push("", "התשלומים נשארים כמו שהם.", own || "יש שאלות? אפשר פשוט להשיב למייל הזה.", "", ...end);
    return { subject: `שינוי חוג: ${input.to.name}`, body: lines.join("\n") };
  }
  lines.push(parent ? `Hi ${parent},` : "Hi,", "");
  lines.push(who ? `${who} is moving from ${input.from.name} to ${input.to.name}.` : `The class is changing from ${input.from.name} to ${input.to.name}.`);
  if (when) lines.push(`From the next class: ${when}.`);
  if (input.to.location) lines.push(`Where: ${input.to.location}`);
  lines.push("", "Payments stay as they are.", own || "Any questions? Just reply to this email.", "", ...end);
  return { subject: `Class change: ${input.to.name}`, body: lines.join("\n") };
}

/** The parents' email: English, then Hebrew. */
export function classMoveEmail(input: {
  parentName: string | null;
  studentName: string | null;
  from: MoveClass;
  to: MoveClass;
  studio: string;
  words?: MoveWords | null;
}): EmailText {
  return bilingualEmail(oneLanguage("en", input), oneLanguage("he", input));
}
