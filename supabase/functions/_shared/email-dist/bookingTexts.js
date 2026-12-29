/* @ts-self-types="./bookingTexts.d.ts" */
/**
 * The words a package at a time shows when clients book it (owner, 29 Dec 2026: "if enhancing make
 * it enhance for everyone"): its name in each language, a line about it, one question with answers
 * to pick from, and what to have ready, said once it is booked.
 * Saved on the package (offerings.booking_texts). What the client picked is copied onto the booking
 * (engagements.booking_answer) as it read then, so changing the package never changes a booking.
 *
 * Pure and dependency-free: used by the web app and, through email-dist, by the Edge Functions.
 */
import { fallbackChain, SUPPORTED_LANGUAGES } from './i18n/languages.js';
export const BOOKING_TEXT_MAX = 200;
export const BOOKING_ANSWERS_MAX = 10;
function localText(raw) {
    if (!raw || typeof raw !== 'object')
        return {};
    const out = {};
    for (const code of SUPPORTED_LANGUAGES) {
        const value = raw[code];
        if (typeof value === 'string' && value.trim())
            out[code] = value.trim().slice(0, BOOKING_TEXT_MAX);
    }
    return out;
}
const isEmpty = (text) => Object.keys(text).length === 0;
/** The words in this language, else its fallback languages, else any language that has them. */
export function pickLocalText(text, language) {
    if (!text)
        return '';
    for (const code of [...fallbackChain(language), ...SUPPORTED_LANGUAGES]) {
        if (text[code])
            return text[code];
    }
    return '';
}
/** Reads offerings.booking_texts. Empty words are left out; anything else is ignored. */
export function parseBookingTexts(raw) {
    if (!raw || typeof raw !== 'object')
        return {};
    const { answers, ...words } = raw;
    const list = Array.isArray(answers) ? answers.map(localText).filter((a) => !isEmpty(a)).slice(0, BOOKING_ANSWERS_MAX) : [];
    const out = list.length ? { answers: list } : {};
    for (const key of ['name', 'about', 'question', 'prepare']) {
        const text = localText(words[key]);
        if (!isEmpty(text))
            out[key] = text;
    }
    return out;
}
/** What to save on the package: null when nothing was written. */
export function bookingTextsToSave(texts) {
    const clean = parseBookingTexts(texts);
    return Object.keys(clean).length > 0 ? clean : null;
}
/** The package's name in the reader's language; the ordinary name when it has none of its own. */
export function packageNameIn(pkg, language) {
    return pickLocalText(parseBookingTexts(pkg.booking_texts).name, language) || pkg.name;
}
/** The package's line under its name, or what to have ready, in the reader's language; '' when none. */
export function packageLineIn(rawTexts, key, language) {
    return pickLocalText(parseBookingTexts(rawTexts)[key], language);
}
/** The question and its answers in the reader's language, or null when the package asks nothing. */
export function bookingQuestionIn(rawTexts, language) {
    const texts = parseBookingTexts(rawTexts);
    const answers = (texts.answers ?? []).map((a) => pickLocalText(a, language));
    const question = pickLocalText(texts.question, language);
    return question && answers.length > 0 ? { question, answers } : null;
}
/** The answer the client picked (by its place in the list), ready to keep on the booking. */
export function bookingAnswerAt(rawTexts, index) {
    const texts = parseBookingTexts(rawTexts);
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0)
        return null;
    const answer = texts.answers?.[index];
    return texts.question && answer ? { question: texts.question, answer } : null;
}
/** A kept answer in the reader's language: "What do you want to finish?" and what they picked. */
export function bookingAnswerIn(raw, language) {
    if (!raw || typeof raw !== 'object')
        return null;
    const kept = raw;
    const answer = pickLocalText(localText(kept.answer), language);
    return answer ? { question: pickLocalText(localText(kept.question), language), answer } : null;
}
/** A video call link as saved: https only (http is raised to https), or null when it isn't a link. */
export function videoLinkToSave(typed) {
    const text = typed.trim();
    if (!text)
        return null;
    const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text.replace(/^http:/i, 'https:') : `https://${text}`;
    try {
        const url = new URL(withScheme);
        return url.protocol === 'https:' && url.hostname.includes('.') && !url.username && url.href.length <= 500 ? url.href : null;
    }
    catch {
        return null;
    }
}
