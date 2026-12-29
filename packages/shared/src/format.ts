import { minorToMajor } from './money.js'
import { DEFAULT_CURRENCY } from './currency.js';
import { localeOf } from './i18n/languages.js';

/**
 * Time formatting for HH:MM strings with locale support
 */
export function formatTime(time: string, locale: string = 'he-IL') {
  // time is in HH:MM format
  const [hour, minute] = time.split(":").map(Number);
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return date.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    // 24-hour clock in every language (owner, 10 Nov 2026). hourCycle 'h23' avoids "24:30".
    hourCycle: 'h23',
  });
}
/**
 * The Intl locale for an app language ("he", "en") or a locale already ("he-IL", "en-GB").
 * Each language's locale is in the language list; anything unknown gets Hebrew's, the studios' default.
 */
export function localeFor(languageOrLocale: string | null | undefined): string {
  return localeOf(languageOrLocale, 'he')
}

/** The only money formatter: amounts are always in minor units (agorot for ILS). */
export function formatCurrency(
  amountMinor: number,
  currency = DEFAULT_CURRENCY,
  languageOrLocale: string | null | undefined = 'he'
): string {
  const wholeAmount = amountMinor % 100 === 0
  return new Intl.NumberFormat(localeFor(languageOrLocale), {
    style: 'currency',
    currency,
    minimumFractionDigits: wholeAmount ? 0 : 2,
  }).format(minorToMajor(amountMinor))
}

/** A currency's own sign ("₪", "$") for a box that takes an amount, such as a gift discount. */
export function currencySymbol(currency = DEFAULT_CURRENCY): string {
  return (
    new Intl.NumberFormat('en', { style: 'currency', currency }).formatToParts(0).find((p) => p.type === 'currency')?.value ??
    currency
  )
}

/**
 * Date formatting with locale support
 * Always specify Asia/Jerusalem timezone
 */
export function formatDate(
  date: Date | string,
  locale = 'he-IL',
  options?: Intl.DateTimeFormatOptions
): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    ...options,
  }).format(new Date(date))
}

/**
 * A calendar day stored as "YYYY-MM-DD" (a season's start, a VAT period's end), shown in words:
 * "1 Sept 2026" / "1 בספט׳ 2026". Read as that day itself, so no time zone can move it.
 */
export function formatCalendarDay(day: string, locale = 'he-IL', options?: Intl.DateTimeFormatOptions): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!match) return day
  const [, y, m, d] = match
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...options,
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))))
}

/**
 * Israeli phone number formatting
 * Ensures +972 prefix format
 */
export function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.startsWith('972')) return `+${digits}`
  if (digits.startsWith('0')) return `+972${digits.slice(1)}`
  return `+972${digits}`
}

/** Israeli-friendly wa.me number: 05x → 9725x, strips +, spaces, dashes. Null when it isn't one. */
export function whatsAppNumber(phone: string): string | null {
  let digits = phone.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  else if (digits.startsWith('0')) digits = `972${digits.slice(1)}`;
  return /^\d{8,15}$/.test(digits) ? digits : null;
}
