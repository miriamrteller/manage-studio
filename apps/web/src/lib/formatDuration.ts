/**
 * A package or session length in words people use: "5 hours", "1 hour 30 min",
 * "45 min"; in Hebrew "שעה", "שעתיים", "שעה וחצי", "5 שעות" (24 Nov 2026 audit:
 * "300 min" made people work out the hours themselves). Wording: duration.* in the
 * translation files (hours has a plural form per language).
 */
import { languageOf } from '@shared/i18n/languages';
import { copyIn } from '@shared/i18n/copy';

export function formatDuration(totalMinutes: number, language: string): string {
  const t = copyIn(languageOf(language));
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const hours = h === 0 ? '' : t('duration.hours', { count: h });
  if (!m) return hours || t('duration.minutes', { m: 0 });
  if (!hours) return t('duration.minutes', { m });
  return m === 30 ? t('duration.hours_half', { hours }) : t('duration.hours_minutes', { hours, m });
}
