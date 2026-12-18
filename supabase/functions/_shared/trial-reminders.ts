/**
 * Free trial class emails (owner, 2 Dec 2026):
 *  - the trial-morning email, on each trial date, to everyone who asked for the
 *    trial: booked (signed) -> time, where, what to wear; not signed yet -> the
 *    same plus the link to sign the form, which books the place;
 *  - the booking confirmation, straight after the form is signed.
 *
 * Config: tenants.class_reminders.trial = {
 *   dates: ['YYYY-MM-DD', ...],       // one-off trial days (optional; else each trial has its own day)
 *   class_question: 'c_cls',          // the lead-form answer that names the class
 *   class_offerings: [offering ids],  // in that question's option order
 * }
 * Sent once per lead and trial date (notification_log dunning_key unique
 * index); on the trial day itself the confirmation and the morning email share
 * one key, so nobody gets both.
 */
import { bilingualEmail, jewishDate, type EmailText } from "./bilingual-email.ts";
import { formatDay, formatClassTime } from "./class-reminders.ts";
import type { Language } from "./email-dist/i18n/languages.js";

export interface TrialConfig {
  dates: string[];
  class_question: string;
  class_offerings: string[];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseTrialConfig(classReminders: unknown): TrialConfig | null {
  const obj = classReminders && typeof classReminders === "object" && !Array.isArray(classReminders)
    ? (classReminders as Record<string, unknown>).trial
    : null;
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const t = obj as Record<string, unknown>;
  const dates = Array.isArray(t.dates)
    ? [...new Set(t.dates.filter((d): d is string => typeof d === "string" && ISO_DATE.test(d)))].sort()
    : [];
  const question = typeof t.class_question === "string" && /^c_[a-z0-9_]{1,40}$/i.test(t.class_question)
    ? t.class_question
    : "";
  const offerings = Array.isArray(t.class_offerings)
    ? t.class_offerings.map((id) => (typeof id === "string" && UUID.test(id) ? id : ""))
    : [];
  // No dates: trials are sent by the studio, each for its own day (trial-booking.ts).
  if (!question || offerings.every((id) => !id)) return null;
  return { dates, class_question: question, class_offerings: offerings.slice(0, 50) };
}

/** The first trial date on or after `today`, or null. */
export function nextTrialDate(config: TrialConfig, today: string): string | null {
  return config.dates.find((d) => d >= today) ?? null;
}

interface AnswerLike {
  value?: unknown;
}

/**
 * The lead's chosen classes (offering ids) from its form answers: one (a
 * select) or several (a multi_select, owner 2 Dec 2026: "the class or classes").
 */
export function trialOfferingIds(config: TrialConfig, answers: unknown): string[] {
  if (!answers || typeof answers !== "object") return [];
  const answer = (answers as Record<string, AnswerLike | undefined>)[config.class_question];
  const values = Array.isArray(answer?.value) ? answer.value : answer?.value === undefined ? [] : [answer.value];
  const out: string[] = [];
  for (const v of values) {
    const index = Number(v);
    const id = Number.isInteger(index) && index >= 0 ? config.class_offerings[index] : "";
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/** The lead's (first) chosen class, or null. */
export function trialOfferingId(config: TrialConfig, answers: unknown): string | null {
  return trialOfferingIds(config, answers)[0] ?? null;
}

/**
 * A class as the studio's form names it, in each language: the class
 * question's option for that class (e.g. "Grades 3–5 · Wed 5:15–6:00"), or null.
 */
export function classOptionLabel(
  leadForm: unknown,
  config: TrialConfig,
  offeringId: string,
): { en: string; he: string } | null {
  const index = config.class_offerings.indexOf(offeringId);
  const custom = leadForm && typeof leadForm === "object" ? (leadForm as { custom?: unknown }).custom : null;
  if (index < 0 || !Array.isArray(custom)) return null;
  const q = custom.find((c) => c && typeof c === "object" && `c_${(c as { id?: unknown }).id}` === config.class_question) as
    | { options?: unknown }
    | undefined;
  const option = Array.isArray(q?.options) ? q.options[index] as { en?: unknown; he?: unknown } | undefined : undefined;
  const en = typeof option?.en === "string" ? option.en.trim() : "";
  const he = typeof option?.he === "string" ? option.he.trim() : "";
  if (!en && !he) return null;
  return { en: en || he, he: he || en };
}

/** True when the lead answered "Yes" (option 0) to the studio's trial question. */
export function saidYesToTrial(trialAnswerKey: string | null, answers: unknown): boolean {
  if (!trialAnswerKey || !answers || typeof answers !== "object") return false;
  const answer = (answers as Record<string, AnswerLike | undefined>)[trialAnswerKey];
  return String(answer?.value ?? "") === "0";
}

/** The lead-form answer key of the studio's trial question (tenants.lead_form), e.g. "c_trial". */
export function trialAnswerKey(leadForm: unknown): string | null {
  const custom = leadForm && typeof leadForm === "object" ? (leadForm as { custom?: unknown }).custom : null;
  if (!Array.isArray(custom)) return null;
  const q = custom.find((c) => c && typeof c === "object" && (c as { trial?: unknown }).trial === true) as
    | { id?: unknown }
    | undefined;
  return typeof q?.id === "string" ? `c_${q.id}` : null;
}

/** notification_log dunning_key: one trial-day email per lead and date. */
export function trialDayKey(leadId: string, date: string): string {
  return `trial-day:${leadId}:${date}`;
}

export interface TrialEmailInput {
  parentName: string | null;
  childName: string | null;
  className: string;
  /** The class in Hebrew (e.g. the form's "כיתות ג׳–ה׳ · רביעי 5:15–6:00"); falls back to className. */
  classNameHe?: string | null;
  date: string;
  startTime: string;
  endTime: string | null;
  location: string | null;
  /** Hebrew address; falls back to `location`. */
  locationHe?: string | null;
  wearEn: string;
  wearHe: string;
  studio: string;
  /** Link to sign the form; set when the lead has not signed yet. */
  signLink: string | null;
  /** True on the trial day itself ("today"), false for a later date. */
  isToday: boolean;
  /**
   * The studio's own opening and sign-off in each language (trial link email, owner 17 Dec 2026).
   * The opening replaces the first line; the class, the sign link, the day, where and what to wear stay.
   */
  words?: { message: { en: string; he: string }; signoff: { en: string; he: string } } | null;
}

function first(name: string | null): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

function when(input: TrialEmailInput, lang: Language): string {
  const time = formatClassTime(input.startTime, lang) + (input.endTime ? `–${formatClassTime(input.endTime, lang)}` : "");
  const jd = jewishDate(input.date, lang);
  const day = `${formatDay(input.date, lang)}${jd ? ` (${jd})` : ""}`;
  if (lang === "he") return input.isToday ? `היום, ${day}, ${time}` : `${day}, ${time}`;
  return input.isToday ? `today, ${day}, at ${time}` : `${day}, at ${time}`;
}

function details(input: TrialEmailInput, lang: Language): string[] {
  const he = lang === "he";
  const lines: string[] = [];
  lines.push(`${he ? "מתי" : "When"}: ${when(input, lang)}`);
  const where = he ? input.locationHe || input.location : input.location;
  if (where) lines.push(`${he ? "איפה" : "Where"}: ${where}`);
  const wear = he ? input.wearHe || input.wearEn : input.wearEn || input.wearHe;
  if (wear) lines.push(`${he ? "מה ללבוש" : "What to wear"}: ${wear}`);
  return lines;
}

function oneLanguage(input: TrialEmailInput, kind: "morning" | "booked", lang: Language): EmailText {
  const he = lang === "he";
  const parent = first(input.parentName);
  const child = first(input.childName);
  const cls = he ? input.classNameHe || input.className : input.className;
  const lines: string[] = [he ? (parent ? `שלום ${parent},` : "שלום,") : (parent ? `Hi ${parent},` : "Hi,"), ""];
  const own = input.words?.message[lang]?.trim();
  const signoff = input.words?.signoff[lang]?.trim();

  if (own) {
    // Their words, then the class and the next step, which stay locked.
    lines.push(own, "", he ? `שיעור ניסיון חינמי${child ? ` של ${child}` : ""}: ${cls}` : `${child ? `${child}'s free` : "Free"} trial class: ${cls}`);
    if (input.signLink) {
      lines.push(he ? "כדי לשמור את המקום, נא לחתום על הטופס שלנו:" : "To book the place, please sign our form:", input.signLink);
    } else if (kind === "booked") {
      lines.push(he ? "המקום שמור." : "The place is booked.");
    }
    lines.push("");
  } else if (input.signLink) {
    lines.push(
      he
        ? `שיעור הניסיון החינמי${child ? ` של ${child}` : ""} (${cls}) ${input.isToday ? "היום" : "מחכה לכם"}. נשאר רק צעד אחד: לחתום על הטופס שלנו, וזה שומר את המקום:`
        : `${child ? `${child}'s` : "Your"} free trial class (${cls}) is ${input.isToday ? "today" : "coming up"}. One quick step left: sign our form, which books the place:`,
      input.signLink,
      "",
    );
  } else if (kind === "booked") {
    lines.push(
      he
        ? `שיעור הניסיון החינמי${child ? ` של ${child}` : ""} (${cls}) שמור. מחכים לכם!`
        : `${child ? `${child}'s` : "Your"} free trial class (${cls}) is booked. We can't wait to see you!`,
      "",
    );
  } else {
    lines.push(
      he
        ? `נתראה היום בשיעור הניסיון${child ? ` של ${child}` : ""} (${cls})!`
        : `See you today at ${child ? `${child}'s` : "your"} trial class (${cls})!`,
      "",
    );
  }
  lines.push(...details(input, lang), "");
  if (signoff) lines.push(signoff, "");
  lines.push(input.studio);

  // Owner, 16 Dec 2026: every reminder names the child, in the subject too.
  let subject: string;
  if (input.signLink) {
    subject = he
      ? (input.isToday
        ? `שיעור ניסיון${child ? ` של ${child}` : ""} היום: צעד אחד קטן`
        : `שיעור הניסיון${child ? ` של ${child}` : ""}: צעד אחד קטן`)
      : (input.isToday
        ? `${child ? `${child}'s trial` : "Trial"} class today: one quick step`
        : `${child ? `${child}'s` : "Your"} trial class: one quick step`);
  } else if (kind === "booked") {
    subject = he
      ? `שיעור הניסיון החינמי${child ? ` של ${child}` : ""} שמור`
      : `${child ? `${child}'s` : "Your"} free trial class is booked`;
  } else {
    subject = he
      ? `נתראה היום בשיעור הניסיון${child ? ` של ${child}` : ""}!`
      : `See you today at ${child ? `${child}'s` : "the"} trial class!`;
  }
  return { subject, body: lines.join("\n") };
}

/** The trial-morning email (or, with kind "booked", the confirmation): English, then Hebrew. */
export function trialEmail(input: TrialEmailInput, kind: "morning" | "booked"): EmailText {
  return bilingualEmail(oneLanguage(input, kind, "en"), oneLanguage(input, kind, "he"));
}

/**
 * The class as the parent picked it on the form, in each language: its age
 * group and time, e.g. "Grades 3–5 · Wed 5:15–6:00" (owner, 2 Dec 2026), or null.
 */
export function pickedClassLabel(config: TrialConfig, answers: unknown): { en: string; he: string } | null {
  if (!answers || typeof answers !== "object") return null;
  const answer = (answers as Record<string, { display?: unknown } | undefined>)[config.class_question];
  const shown = Array.isArray(answer?.display) ? answer.display[0] as { en?: unknown; he?: unknown } | undefined : undefined;
  const en = typeof shown?.en === "string" ? shown.en.trim() : "";
  const he = typeof shown?.he === "string" ? shown.he.trim() : "";
  if (!en && !he) return null;
  return { en: en || he, he: he || en };
}
