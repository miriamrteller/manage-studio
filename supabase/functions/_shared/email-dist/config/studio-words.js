/* @ts-self-types="./studio-words.d.ts" */
/**
 * The studio's own word for its work: Projects, Shoots, Jobs, Appointments and so on.
 *
 * One list, in every language, for the whole product. Screens and emails never type such a word:
 * a text says %project% (or %appointment%) and this file puts the studio's word there, with the
 * right "a/an" in English and the right gender in Hebrew. `studio-words-guard.test.ts` fails when
 * a text types one of these words itself.
 *
 * A studio has up to two words, one for each way of working (Settings > How you work):
 * - project: work with a quote, a deposit and a balance
 * - appointment: a time the client picks online
 *
 * Tokens (the same with "appointment"):
 *   %project% %projects% %Project% %Projects%      the word; a capital letter for English
 *   %a_project% %A_project%                        English: "a job", "an event"
 *   %the_project% %the_projects%                   Hebrew: with ה ("הצילום")
 *   %project_def%                                  Hebrew: the definite form after ל/ב/כ ("לצילום")
 *   %project:חדש|חדשה%                              Hebrew: the form that agrees (masculine|feminine)
 *   %client_project% %client_the_project% ...      the same, with the word the studio's client reads
 */
import { WORD_GRAMMAR } from '../i18n/studio-word-grammar.js';
import { SUPPORTED_LANGUAGES } from '../i18n/languages.js';
export const WORK_KINDS = ['project', 'appointment'];
const inEveryLanguage = (pick) => Object.fromEntries(SUPPORTED_LANGUAGES.map((code) => [code, pick(code)]));
/** The words a studio can pick, in the order the dropdown shows them. */
export const WORD_IDS = Object.keys(WORD_GRAMMAR.en.words);
export const WORDS = Object.fromEntries(WORD_IDS.map((id) => [id, inEveryLanguage((language) => WORD_GRAMMAR[language].words[id])]));
/** What a client reads where the studio's own word is office talk: "Your booking", not "Your job". */
const BOOKING = inEveryLanguage((language) => WORD_GRAMMAR[language].booking);
const CLIENTS_READ_BOOKING = ['projects', 'jobs', 'cases'];
/** One written form as typed: 1 to 30 letters once trimmed (is_studio_words() in the database checks the same). */
function formOf(raw) {
    const text = typeof raw === 'string' ? raw.trim() : '';
    return text.length > 0 && text.length <= 30 ? text : null;
}
/** One choice, or null when it is not a word from the list or a whole word of the studio's own. */
function choiceOf(raw) {
    const { word, own } = (raw ?? {});
    if (word !== undefined)
        return WORD_IDS.includes(word) ? { word: word } : null;
    const typed = {};
    for (const code of SUPPORTED_LANGUAGES) {
        const forms = own?.[code];
        const one = formOf(forms?.one);
        const many = formOf(forms?.many);
        const gender = forms?.gender === 'm' || forms?.gender === 'f' ? forms.gender : undefined;
        if (!one || !many || (WORD_GRAMMAR[code].gendered && !gender))
            return null;
        typed[code] = gender ? { one, many, gender } : { one, many };
    }
    return { own: typed };
}
/** The choices as the set-up sends them, or null when any of them is not one. */
export function checkWordChoices(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
        return null;
    const out = {};
    for (const kind of WORK_KINDS) {
        const given = raw[kind];
        if (given === undefined)
            continue;
        const choice = choiceOf(given);
        if (!choice)
            return null;
        out[kind] = choice;
    }
    return out;
}
/** Reads tenants.labels.words. Anything unreadable counts as not chosen. */
export function parseWordChoices(labels) {
    const words = labels?.words;
    const out = {};
    for (const kind of WORK_KINDS) {
        const choice = choiceOf(words?.[kind]);
        if (choice)
            out[kind] = choice;
    }
    return out;
}
/** The word a business type starts with, until the studio chooses. */
export function defaultWord(kind, skin) {
    if (kind === 'appointment')
        return 'appointments';
    return skin === 'photographer' ? 'shoots' : 'projects';
}
/** The word from the list a studio uses for one way of working; null when it typed its own. */
export function wordIdFor(choices, kind, skin) {
    const choice = choices[kind] ?? { word: defaultWord(kind, skin) };
    return 'word' in choice ? choice.word : null;
}
export function resolveStudioWords(choices, skin) {
    const pick = (kind) => {
        const choice = choices[kind] ?? { word: defaultWord(kind, skin) };
        if ('own' in choice)
            return { word: choice.own, client: choice.own };
        return { word: WORDS[choice.word], client: CLIENTS_READ_BOOKING.includes(choice.word) ? BOOKING : WORDS[choice.word] };
    };
    const project = pick('project');
    const appointment = pick('appointment');
    return {
        project: project.word,
        appointment: appointment.word,
        client: { project: project.client, appointment: appointment.client },
        photography: skin === 'photographer',
    };
}
/** The words of a studio's row (tenants.skin and tenants.labels): what every email is written with. */
export function studioWordsOf(tenant) {
    return resolveStudioWords(parseWordChoices(tenant?.labels), typeof tenant?.skin === 'string' ? tenant.skin : null);
}
export const GENERAL_WORDS = resolveStudioWords({}, 'generic');
const TOKEN = /%(client_)?(?:(the_|a_|A_)?(project|appointment|Project|Appointment)(s|_def)?|(project|appointment):([^%|]*)\|([^%|]*))%/g;
/** Whether a text has a place for the studio's words (used by the guard tests and the text builders). */
export function hasStudioWord(text) {
    return new RegExp(TOKEN.source).test(text);
}
/** Puts the studio's words into a text. A text without tokens comes back as it is. */
export function withStudioWords(text, words, language) {
    if (!text.includes('%'))
        return text;
    const grammar = WORD_GRAMMAR[language];
    return text.replace(TOKEN, (_all, client, before, name, ending, agreeWith, masculine, feminine) => {
        const kind = (name ?? agreeWith).toLowerCase();
        const word = (client ? words.client[kind] : words[kind])[language];
        if (agreeWith)
            return word.gender === 'f' ? feminine : masculine;
        return grammar.put(word, {
            many: ending === 's',
            before: before ?? null,
            definite: ending === '_def',
            capital: /^[A-Z]/.test(name),
        });
    });
}
/** The same for every text inside an object or list (an email's strings, a screen's texts). */
export function withStudioWordsIn(value, words, language) {
    if (typeof value === 'string')
        return withStudioWords(value, words, language);
    if (Array.isArray(value))
        return value.map((item) => withStudioWordsIn(item, words, language));
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withStudioWordsIn(item, words, language)]));
    }
    return value;
}
