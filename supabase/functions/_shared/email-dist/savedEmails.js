/* @ts-self-types="./savedEmails.d.ts" */
import { marketingFooterText, withAdvertisementPrefix } from './autoEmails.js';
import { emailPageShell, escapeHtml } from './leadShare.js';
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
/**
 * A saved email as it goes out (Communications Law §30A): "פרסומת" first in the subject, and who sends
 * it with a stop link under it, in the email's language.
 */
export function savedEmailAd(email, sender, stopUrl) {
    const details = ['OpalSwift', sender.address, sender.phone].map((v) => v?.trim()).filter(Boolean).join(', ');
    const link = escapeHtml(stopUrl);
    const footer = escapeHtml(marketingFooterText(email.lang, details, stopUrl))
        .split(link).join(`<a href="${link}" style="color:#4B5563">${link}</a>`)
        .replace(/\n/g, '<br>');
    return {
        subject: withAdvertisementPrefix(email.subject),
        html: savedEmailPage({
            ...email,
            html: `${email.html}<p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#4B5563;overflow-wrap:anywhere">${footer}</p>`,
        }),
    };
}
const ADDRESS = /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/;
/** A pasted list: one a line, or with commas, as plain addresses or "Name <address>". Each address once. */
export function parsePastedPeople(text) {
    const people = new Map();
    const wrong = [];
    const add = (address, name) => {
        const email = address.trim().toLowerCase();
        if (!ADDRESS.test(email) || email.length > 320)
            wrong.push(address.trim());
        else if (!people.has(email))
            people.set(email, { email, name: name.trim() || null });
    };
    // A comma inside a quoted name ("Last, First" <…>) is part of the name.
    const plain = text.replace(/"([^"\n]*)"/g, (_, name) => name.replace(/[,;]/g, ' '));
    for (const part of plain.split(/[\n,;]+/).map((p) => p.trim()).filter(Boolean)) {
        const named = /^([^<>]*)<([^<>]*)>$/.exec(part);
        if (named)
            add(named[2], named[1]);
        else if (part.split(/\s+/).every((word) => ADDRESS.test(word)))
            part.split(/\s+/).forEach((word) => add(word, ''));
        else
            wrong.push(part);
    }
    return { people: [...people.values()], wrong };
}
