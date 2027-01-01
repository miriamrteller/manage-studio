/* @ts-self-types="./savedEmails.d.ts" */
import { emailPageShell } from './leadShare.js';
import { SUPPORTED_LANGUAGES } from './i18n/languages.js';
/** The email in this language, or in another it has. */
export function savedEmailIn(words, lang) {
    for (const l of [lang, ...SUPPORTED_LANGUAGES]) {
        const found = words[l];
        if (found)
            return { lang: l, ...found };
    }
    return null;
}
/** The whole page of a saved email, as it is sent and as the owner sees it. */
export function savedEmailPage(email) {
    return emailPageShell(email.lang, email.html);
}
