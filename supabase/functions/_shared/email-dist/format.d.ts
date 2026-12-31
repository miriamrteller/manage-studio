/**
 * Time formatting for HH:MM strings with locale support
 */
export declare function formatTime(time: string, locale?: string): string;
/**
 * The Intl locale for an app language ("he", "en") or a locale already ("he-IL", "en-GB").
 * Each language's locale is in the language list; anything unknown gets Hebrew's, the studios' default.
 */
export declare function localeFor(languageOrLocale: string | null | undefined): string;
/** The only money formatter: amounts are always in minor units (agorot for ILS). */
export declare function formatCurrency(amountMinor: number, currency?: string, languageOrLocale?: string | null | undefined): string;
/** A currency's own sign ("₪", "$") for a box that takes an amount, such as a gift discount. */
export declare function currencySymbol(currency?: string): string;
/**
 * Date formatting with locale support
 * Always specify Asia/Jerusalem timezone
 */
export declare function formatDate(date: Date | string, locale?: string, options?: Intl.DateTimeFormatOptions): string;
/**
 * A calendar day stored as "YYYY-MM-DD" (a season's start, a VAT period's end), shown in words:
 * "1 Sept 2026" / "1 בספט׳ 2026". Read as that day itself, so no time zone can move it.
 */
export declare function formatCalendarDay(day: string, locale?: string, options?: Intl.DateTimeFormatOptions): string;
/**
 * Israeli phone number formatting
 * Ensures +972 prefix format
 */
export declare function formatPhone(phone: string): string;
/** Israeli-friendly wa.me number: 05x → 9725x, strips +, spaces, dashes. Null when it isn't one. */
export declare function whatsAppNumber(phone: string): string | null;
//# sourceMappingURL=format.d.ts.map