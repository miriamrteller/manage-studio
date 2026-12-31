/* @ts-self-types="./legal-shown-text.d.ts" */
/**
 * The part of a docs/legal document whose change moves its "Last updated" date (31 Dec 2026):
 * the text readers see, without the internal header (the leading quote block), the drafting
 * notes after the last "---" and the date itself. A lawyer note or a new date alone never
 * counts as a change. Used by scripts/legal-last-changed.mjs and its guard test.
 */
export function legalShownText(markdown) {
    let text = markdown.replace(/\r\n/g, '\n');
    text = text.replace(/^(?:>.*\n)+\s*/, '');
    const hr = text.lastIndexOf('\n---\n');
    if (hr !== -1)
        text = text.slice(0, hr) + '\n';
    return text.replace(/(Last updated:|עדכון אחרון:)\s*(?:\[\[[^\]]+\]\]|\d{1,2} \S+ \d{4})/g, '$1 DATE');
}
/** True when the document has a "Last updated" line to fill. */
export function legalHasLastUpdated(markdown) {
    return /(Last updated:|עדכון אחרון:)/.test(markdown);
}
/**
 * A "Last updated" day (yyyy-mm-dd) in words: "29 December 2026" / "29 בדצמבר 2026". Read as
 * that calendar day, so no time zone moves it. Takes the locale (localeOf in i18n/languages):
 * the website's build script runs this file directly in Node.
 */
export function legalDateWords(day, locale) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
    if (!match)
        return day;
    const [, y, m, d] = match;
    return new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
    }).format(new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))));
}
