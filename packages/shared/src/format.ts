import { minorToMajor } from './money.js'
import { DEFAULT_CURRENCY } from './currency.js';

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
/** The Intl locale for an app language ("he", "en") or a locale already ("he-IL", "en-GB"). */
export function localeFor(languageOrLocale: string | null | undefined): string {
  return languageOrLocale?.toLowerCase().startsWith('en') ? 'en-GB' : 'he-IL'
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
 * Israeli phone number formatting
 * Ensures +972 prefix format
 */
export function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  if (digits.startsWith('972')) return `+${digits}`
  if (digits.startsWith('0')) return `+972${digits.slice(1)}`
  return `+972${digits}`
}
