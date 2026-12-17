import { localeFor } from '@shared/format';

/** A calendar date (YYYY-MM-DD) shown as-is in Asia/Jerusalem. */
export function formatQuoteDate(isoDate: string | null | undefined, language: string): string {
  if (!isoDate) return '—';
  const date = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(localeFor(language), {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jerusalem',
  }).format(date);
}
