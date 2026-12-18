/**
 * Bilingual emails (owner, 2 Dec 2026): every automatic email starts with a
 * small Hebrew note that the Hebrew is below, then the English, then the
 * Hebrew. Pure, no I/O.
 */
import type { Language } from "./email-dist/i18n/languages.js";

export interface EmailText {
  subject: string;
  body: string;
}

/** The small note at the very top: "Hebrew below". */
export const HEBREW_BELOW_NOTE = "‏עברית בהמשך ⬇";

const RLM = "‏";

/** Marks each Hebrew line right-to-left so punctuation sits on the correct side. */
function rtlLines(text: string): string {
  return text
    .split("\n")
    .map((line) => (line.trim() ? `${RLM}${line}` : line))
    .join("\n");
}

export function bilingualEmail(en: EmailText, he: EmailText): EmailText {
  return {
    subject: `${en.subject} | ${he.subject}`,
    body: [HEBREW_BELOW_NOTE, "", en.body, "", "* * *", "", rtlLines(he.body)].join("\n"),
  };
}

const ONES = ["", "א", "ב", "ג", "ד", "ה", "ו", "ז", "ח", "ט"];
const TENS = ["", "י", "כ", "ל"];

/** 1..30 in Hebrew numerals with geresh/gershayim: 15 = ט״ו, 16 = ט״ז, 22 = כ״ב. */
export function hebrewNumeral(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 39) return String(n);
  let letters: string;
  if (n === 15) letters = "טו";
  else if (n === 16) letters = "טז";
  else letters = TENS[Math.floor(n / 10)] + ONES[n % 10];
  return letters.length === 1 ? `${letters}׳` : `${letters.slice(0, -1)}״${letters.slice(-1)}`;
}

/** The Jewish date of an ISO date: "22 Kislev" / "כ״ב בכסלו". */
export function jewishDate(isoDate: string, lang: Language): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  try {
    if (lang === "en") {
      return new Intl.DateTimeFormat("en-u-ca-hebrew", { day: "numeric", month: "long", timeZone: "UTC" }).format(d);
    }
    const parts = new Intl.DateTimeFormat("he-u-ca-hebrew", { day: "numeric", month: "long", timeZone: "UTC" })
      .formatToParts(d);
    const day = Number(parts.find((p) => p.type === "day")?.value);
    const month = parts.find((p) => p.type === "month")?.value ?? "";
    return `${hebrewNumeral(day)} ${month.startsWith("ב") ? month : `ב${month}`}`;
  } catch {
    return "";
  }
}
