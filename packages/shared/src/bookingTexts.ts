/**
 * The words a package at a time shows when clients book it (owner, 29 Dec 2026: "if enhancing make
 * it enhance for everyone"): its name in each language, a line about it, one question with answers
 * to pick from, and what to have ready, said once it is booked.
 * Saved on the package (offerings.booking_texts). What the client picked is copied onto the booking
 * (engagements.booking_answer) as it read then, so changing the package never changes a booking.
 *
 * Pure and dependency-free: used by the web app and, through email-dist, by the Edge Functions.
 */
import { fallbackChain, SUPPORTED_LANGUAGES, type Language } from './i18n/languages.js';

/** The same words in each language; a language that is left out falls back to another. */
export type LocalText = Partial<Record<Language, string>>;

export interface BookingTexts {
  name?: LocalText;
  /** A line under the name, before booking. */
  about?: LocalText;
  question?: LocalText;
  answers?: LocalText[];
  /** What to have ready: on the booked page and in the booking email. */
  prepare?: LocalText;
}

/** What the client picked, as it read when they booked (engagements.booking_answer). */
export interface BookingAnswer {
  question: LocalText;
  answer: LocalText;
}

export const BOOKING_TEXT_MAX = 200;
export const BOOKING_ANSWERS_MAX = 10;

function localText(raw: unknown): LocalText {
  if (!raw || typeof raw !== 'object') return {};
  const out: LocalText = {};
  for (const code of SUPPORTED_LANGUAGES) {
    const value = (raw as Record<string, unknown>)[code];
    if (typeof value === 'string' && value.trim()) out[code] = value.trim().slice(0, BOOKING_TEXT_MAX);
  }
  return out;
}

const isEmpty = (text: LocalText): boolean => Object.keys(text).length === 0;

/** The words in this language, else its fallback languages, else any language that has them. */
export function pickLocalText(text: LocalText | null | undefined, language: Language): string {
  if (!text) return '';
  for (const code of [...fallbackChain(language), ...SUPPORTED_LANGUAGES]) {
    if (text[code]) return text[code];
  }
  return '';
}

/** Reads offerings.booking_texts. Empty words are left out; anything else is ignored. */
export function parseBookingTexts(raw: unknown): BookingTexts {
  if (!raw || typeof raw !== 'object') return {};
  const { answers, ...words } = raw as Record<string, unknown>;
  const list = Array.isArray(answers) ? answers.map(localText).filter((a) => !isEmpty(a)).slice(0, BOOKING_ANSWERS_MAX) : [];
  const out: BookingTexts = list.length ? { answers: list } : {};
  for (const key of ['name', 'about', 'question', 'prepare'] as const) {
    const text = localText(words[key]);
    if (!isEmpty(text)) out[key] = text;
  }
  return out;
}

/** What to save on the package: null when nothing was written. */
export function bookingTextsToSave(texts: BookingTexts): BookingTexts | null {
  const clean = parseBookingTexts(texts);
  return Object.keys(clean).length > 0 ? clean : null;
}

/** The package's name in the reader's language; the ordinary name when it has none of its own. */
export function packageNameIn(pkg: { name: string; booking_texts?: unknown }, language: Language): string {
  return pickLocalText(parseBookingTexts(pkg.booking_texts).name, language) || pkg.name;
}

/** The package's line under its name, or what to have ready, in the reader's language; '' when none. */
export function packageLineIn(rawTexts: unknown, key: 'about' | 'prepare', language: Language): string {
  return pickLocalText(parseBookingTexts(rawTexts)[key], language);
}

/** The question and its answers in the reader's language, or null when the package asks nothing. */
export function bookingQuestionIn(rawTexts: unknown, language: Language): { question: string; answers: string[] } | null {
  const texts = parseBookingTexts(rawTexts);
  const answers = (texts.answers ?? []).map((a) => pickLocalText(a, language));
  const question = pickLocalText(texts.question, language);
  return question && answers.length > 0 ? { question, answers } : null;
}

/** The answer the client picked (by its place in the list), ready to keep on the booking. */
export function bookingAnswerAt(rawTexts: unknown, index: unknown): BookingAnswer | null {
  const texts = parseBookingTexts(rawTexts);
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) return null;
  const answer = texts.answers?.[index];
  return texts.question && answer ? { question: texts.question, answer } : null;
}

/** A kept answer in the reader's language: "What do you want to finish?" and what they picked. */
export function bookingAnswerIn(raw: unknown, language: Language): { question: string; answer: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const kept = raw as Record<string, unknown>;
  const answer = pickLocalText(localText(kept.answer), language);
  return answer ? { question: pickLocalText(localText(kept.question), language), answer } : null;
}

/** A video call link as saved: https only (http is raised to https), or null when it isn't a link. */
export function videoLinkToSave(typed: string): string | null {
  const text = typed.trim();
  if (!text) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text.replace(/^http:/i, 'https:') : `https://${text}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === 'https:' && url.hostname.includes('.') && !url.username && url.href.length <= 500 ? url.href : null;
  } catch {
    return null;
  }
}
