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
import { isolateIn } from "./bidi.ts";
import { copyIn } from "./email-dist/i18n/copy.js";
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

/** "Tuesday at 5:00" / "יום שלישי ב-17:00", or "" with no fixed day. */
export function whenText(c: MoveClass, lang: Language): string {
  const t = copyIn(lang);
  const day = c.day_of_week != null ? t(`class_move.days.${c.day_of_week}`) : null;
  const time = c.start_time ? formatClassTime(c.start_time, lang) : null;
  if (day && time) return t("class_move.day_time", { day, time });
  if (day) return t("class_move.day", { day });
  return time ?? "";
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
  const t = copyIn(lang);
  const iso = (text: string) => isolateIn(lang, text);
  const lines: string[] = [];
  lines.push(parent ? t("class_move.greeting_named", { name: iso(parent) }) : t("class_move.greeting"), "");
  const classes = { from: iso(input.from.name), to: iso(input.to.name) };
  lines.push(who ? t("class_move.moving_student", { ...classes, student: iso(who) }) : t("class_move.moving", classes));
  if (when) lines.push(t("class_move.from_next", { when }));
  if (input.to.location) lines.push(t("class_move.where", { where: iso(input.to.location) }));
  lines.push("", t("class_move.payments"), own || t("class_move.questions"), "", ...end);
  return { subject: t("class_move.subject", { class: input.to.name }), body: lines.join("\n") };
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
