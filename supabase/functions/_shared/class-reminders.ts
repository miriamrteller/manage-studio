/**
 * Automatic class emails to enrolled families (tenants.class_reminders):
 *  - the morning-of reminder: "class today at 4:30", with where and what to wear;
 *  - the no-class notice, 6 days ahead (day after the previous class): "no class next Wednesday".
 *
 * Pure logic, no I/O: run-class-reminders loads the rows and sends. A day has
 * no class when it is a skipped Israeli holiday (the same rule as the
 * timetable) or one of the studio's own closed dates (e.g. Shushan Purim in
 * Jerusalem, or a day off). An explicit session row on a date is the admin's
 * choice and always counts as a class.
 */
import { jewishDate } from "./bilingual-email.ts";
import { localeFor } from "./email-dist/format.js";
import type { Language } from "./email-dist/i18n/languages.js";

export interface ClassRemindersConfig {
  morning: boolean;
  no_class: boolean;
  wear_en: string;
  wear_he: string;
  closed_dates: string[];
  /** Where the classes are, per language (overrides the class's location in emails). */
  where_en: string;
  where_he: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_WEAR = 1000;
const MAX_CLOSED = 100;

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function parseClassReminders(raw: unknown): ClassRemindersConfig {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const closed = Array.isArray(obj.closed_dates)
    ? [...new Set(obj.closed_dates.filter((d): d is string => typeof d === "string" && ISO_DATE.test(d)))].sort()
    : [];
  return {
    morning: obj.morning === true,
    no_class: obj.no_class === true,
    wear_en: text(obj.wear_en, MAX_WEAR),
    wear_he: text(obj.wear_he, MAX_WEAR),
    closed_dates: closed.slice(0, MAX_CLOSED),
    where_en: text(obj.where_en, 300),
    where_he: text(obj.where_he, 300),
  };
}

export interface ReminderOffering {
  id: string;
  name: string;
  /** 0 = Sunday ... 6 = Saturday. */
  day_of_week: number | null;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
  season_start: string | null;
  season_end: string | null;
}

export interface ReminderSession {
  offering_id: string;
  session_date: string;
  start_time: string;
  end_time: string;
}

/** The address for an email in `lang`: the studio's own wording, else the class's location. */
export function whereFor(config: ClassRemindersConfig, lang: Language, classLocation: string | null): string | null {
  const own = lang === "he" ? config.where_he || config.where_en : config.where_en || config.where_he;
  return own || classLocation;
}

/** Day of week (0 = Sunday) of an ISO date. */
export function weekdayOf(isoDate: string): number {
  return new Date(`${isoDate}T12:00:00Z`).getUTCDay();
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function inSeason(o: ReminderOffering, date: string): boolean {
  if (o.season_start && date < o.season_start) return false;
  if (o.season_end && date > o.season_end) return false;
  return true;
}

export interface Occurrence {
  offering: ReminderOffering;
  start_time: string;
  end_time: string | null;
}

/**
 * The class's meeting on `date`, if it is a regular class day, plus whether
 * that day is off. An explicit session on the date is always a class.
 */
export function classOnDate(
  o: ReminderOffering,
  date: string,
  sessions: ReminderSession[],
  isOff: (date: string) => boolean,
): { occurrence: Occurrence; off: boolean } | null {
  const session = sessions.find((s) => s.offering_id === o.id && s.session_date === date);
  if (session) {
    return { occurrence: { offering: o, start_time: session.start_time, end_time: session.end_time }, off: false };
  }
  if (o.day_of_week === null || o.start_time === null) return null;
  if (weekdayOf(date) !== o.day_of_week || !inSeason(o, date)) return null;
  return { occurrence: { offering: o, start_time: o.start_time, end_time: o.end_time }, off: isOff(date) };
}

/** "16:30:00" -> "16:30" (Hebrew) or "4:30" (English, as Israeli parents say it for afternoon classes). */
export function formatClassTime(time: string, lang: Language): string {
  const [h = "0", m = "00"] = time.split(":");
  const hour = Number(h);
  if (lang === "he") return `${String(hour).padStart(2, "0")}:${m}`;
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve}:${m}`;
}

export function formatDay(isoDate: string, lang: Language): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  return new Intl.DateTimeFormat(localeFor(lang), {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(d);
}

function firstName(name: string | null): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

function greeting(name: string | null, lang: Language): string {
  const first = firstName(name);
  if (lang === "he") return first ? `שלום ${first},` : "שלום,";
  return first ? `Hi ${first},` : "Hi,";
}

export interface ReminderEmailInput {
  lang: Language;
  parentName: string | null;
  studentName: string | null;
  className: string;
  date: string;
  startTime: string;
  endTime: string | null;
  location: string | null;
  wear: string;
  studio: string;
}

/** One child's class in a family email. `studentName` null: the parent herself (e.g. the women's class). */
export interface FamilyClass {
  studentName: string | null;
  className: string;
  startTime: string;
  endTime: string | null;
  location: string | null;
}

export interface FamilyEmailInput {
  lang: Language;
  parentName: string | null;
  date: string;
  classes: FamilyClass[];
  wear: string;
  studio: string;
}

/**
 * "Noa", "Noa and Tamar", "Noa, Tamar and Ella"; Hebrew "נועה ותמר".
 * `prefix` is a Hebrew preposition joined to every name ("ל" -> "לנועה ולתמר").
 */
export function joinNames(names: string[], lang: Language, prefix = ""): string {
  const list = names.map((n) => `${prefix}${n}`);
  if (list.length <= 1) return list[0] ?? "";
  const last = list[list.length - 1];
  const rest = list.slice(0, -1);
  return lang === "he" ? `${rest.join(", ")} ו${last}` : `${rest.join(", ")} and ${last}`;
}

/** The children's first names in a family email, in order, each once. */
export function childNames(classes: FamilyClass[]): string[] {
  return [...new Set(classes.map((c) => firstName(c.studentName)).filter(Boolean))];
}

function timeRange(c: { startTime: string; endTime: string | null }, lang: Language): string {
  return formatClassTime(c.startTime, lang) + (c.endTime ? `–${formatClassTime(c.endTime, lang)}` : "");
}

/**
 * The morning-of reminder for one family: every child's class today, named
 * (owner, 16 Dec 2026: every reminder names the child or children). Sisters get
 * one email.
 */
export function familyMorningReminderEmail(input: FamilyEmailInput): { subject: string; body: string } {
  const he = input.lang === "he";
  const classes = [...input.classes].sort((a, b) => a.startTime.localeCompare(b.startTime));
  const names = childNames(classes);
  const first = classes[0];
  const lines: string[] = [greeting(input.parentName, input.lang), ""];
  let subject: string;
  if (classes.length === 1) {
    const who = names[0] ?? "";
    const time = timeRange(first, input.lang);
    if (he) {
      lines.push(who ? `תזכורת: השיעור של ${who} (${first.className}) היום, ${time}.` : `תזכורת: השיעור (${first.className}) היום, ${time}.`);
      subject = who
        ? `תזכורת: השיעור של ${who} (${first.className}) היום ב-${formatClassTime(first.startTime, "he")}`
        : `תזכורת: ${first.className} היום ב-${formatClassTime(first.startTime, "he")}`;
    } else {
      lines.push(who ? `A reminder that ${who}'s class (${first.className}) is today at ${time}.` : `A reminder that ${first.className} is today at ${time}.`);
      subject = who
        ? `Reminder: ${who}'s class (${first.className}) today at ${formatClassTime(first.startTime, "en")}`
        : `Reminder: ${first.className} today at ${formatClassTime(first.startTime, "en")}`;
    }
  } else {
    const who = joinNames(names, input.lang);
    lines.push(he ? "תזכורת לשיעורים של היום:" : "A reminder of today's classes:");
    for (const c of classes) {
      const n = firstName(c.studentName);
      lines.push(`- ${n ? `${n}: ` : ""}${c.className}, ${timeRange(c, input.lang)}`);
    }
    subject = he
      ? `תזכורת: השיעורים${who ? ` של ${who}` : ""} היום מ-${formatClassTime(first.startTime, "he")}`
      : `Reminder: ${who ? `${who}'s classes` : "classes"} today from ${formatClassTime(first.startTime, "en")}`;
  }
  lines.push("");
  const places = [...new Set(classes.map((c) => c.location).filter((l): l is string => !!l))];
  if (places.length === 1) {
    lines.push(`${he ? "איפה" : "Where"}: ${places[0]}`);
  } else {
    for (const c of classes) {
      if (c.location) lines.push(`${he ? "איפה" : "Where"} (${c.className}): ${c.location}`);
    }
  }
  if (input.wear) lines.push(`${he ? "מה ללבוש" : "What to wear"}: ${input.wear}`);
  if (places.length > 0 || input.wear) lines.push("");
  lines.push(he ? "נתראה!" : "See you soon!", input.studio);
  return { subject, body: lines.join("\n") };
}

/** The no-class notice for one family, naming each child and her class. */
export function familyNoClassEmail(input: Omit<FamilyEmailInput, "wear">): { subject: string; body: string } {
  const he = input.lang === "he";
  const jd = jewishDate(input.date, input.lang);
  const day = `${formatDay(input.date, input.lang)}${jd ? ` (${jd})` : ""}`;
  const names = childNames(input.classes);
  const parts = input.classes.map((c) => ({ name: firstName(c.studentName), cls: c.className }));
  let line: string;
  let subject: string;
  if (names.length === 0) {
    const classList = joinNames([...new Set(parts.map((p) => p.cls))], input.lang);
    line = he ? `לידיעתכם, ב${day} אין שיעור (${classList}).` : `Just so you know, there's no ${classList} class on ${day}.`;
    subject = he ? `אין שיעור ב${day}` : `No class on ${day}`;
  } else {
    const named = parts.map((p) => (p.name ? `${p.name} (${p.cls})` : p.cls));
    line = he
      ? `לידיעתכם, ב${day} אין שיעור ${joinNames(named, "he", "ל")}.`
      : `Just so you know, there's no class for ${joinNames(named, "en")} on ${day}.`;
    subject = he
      ? `אין שיעור ${joinNames(names, "he", "ל")} ב${day}`
      : `No class for ${joinNames(names, "en")} on ${day}`;
  }
  return { subject, body: [greeting(input.parentName, input.lang), "", line, "", input.studio].join("\n") };
}

export function morningReminderEmail(input: ReminderEmailInput): { subject: string; body: string } {
  return familyMorningReminderEmail({
    lang: input.lang,
    parentName: input.parentName,
    date: input.date,
    wear: input.wear,
    studio: input.studio,
    classes: [{
      studentName: input.studentName,
      className: input.className,
      startTime: input.startTime,
      endTime: input.endTime,
      location: input.location,
    }],
  });
}

export function noClassEmail(input: Omit<ReminderEmailInput, "startTime" | "endTime" | "location" | "wear">): {
  subject: string;
  body: string;
} {
  return familyNoClassEmail({
    lang: input.lang,
    parentName: input.parentName,
    date: input.date,
    studio: input.studio,
    classes: [{ studentName: input.studentName, className: input.className, startTime: "00:00:00", endTime: null, location: null }],
  });
}
