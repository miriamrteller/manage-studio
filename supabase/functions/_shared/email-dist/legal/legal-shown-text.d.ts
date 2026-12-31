/**
 * The part of a docs/legal document whose change moves its "Last updated" date (31 Dec 2026):
 * the text readers see, without the internal header (the leading quote block), the drafting
 * notes after the last "---" and the date itself. A lawyer note or a new date alone never
 * counts as a change. Used by scripts/legal-last-changed.mjs and its guard test.
 */
export declare function legalShownText(markdown: string): string;
/** True when the document has a "Last updated" line to fill. */
export declare function legalHasLastUpdated(markdown: string): boolean;
/**
 * A "Last updated" day (yyyy-mm-dd) in words: "29 December 2026" / "29 בדצמבר 2026". Read as
 * that calendar day, so no time zone moves it. Takes the locale (localeOf in i18n/languages):
 * the website's build script runs this file directly in Node.
 */
export declare function legalDateWords(day: string, locale: string): string;
//# sourceMappingURL=legal-shown-text.d.ts.map