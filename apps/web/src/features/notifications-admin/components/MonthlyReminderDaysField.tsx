import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  firstDayChoices,
  MONTHLY_DAYS_APART,
  secondDayChoices,
  type MonthlyReminderDays,
} from '@shared/monthlyFees';
import { SavedMark } from '@/components/ui/saved-mark';
import { useMonthlyReminderDays } from '@/features/quotes/hooks/useQuotes';
import { friendlyError } from '@/lib/userError';

/** The second day that goes with a new first day: the one there, or the nearest that is far enough. */
export function daysWithFirst(first: number, [, second]: MonthlyReminderDays): MonthlyReminderDays {
  return [first, Math.max(second, first + MONTHLY_DAYS_APART)];
}

/**
 * "Remind on the 5th and the 15th of the month" under the monthly payment reminders (owner yes,
 * 31 Dec 2026). Saved as soon as a day is picked.
 */
export function MonthlyReminderDaysField() {
  const { t } = useTranslation();
  const id = useId();
  const { days, isLoading, error, save } = useMonthlyReminderDays();

  if (isLoading) return <p role="status" className="text-xs">{t('common.loading')}</p>;
  if (error || !days) {
    return (
      <p role="alert" className="text-xs text-destructive">
        {friendlyError(error, t)}
      </p>
    );
  }
  // While it is being saved, the day just picked shows; if it isn't saved, the old one is back.
  const shown = save.isPending && save.variables ? save.variables : days;
  const [first, second] = shown;
  const select = (which: 'first' | 'second', value: number, choices: number[], pick: (day: number) => MonthlyReminderDays) => (
    <select
      id={`${id}-${which}`}
      aria-label={t(`pages.notifications.standard_reminders.monthly_${which}_day`)}
      aria-describedby={`${id}-hint`}
      className="form-input w-auto py-1"
      value={value}
      disabled={save.isPending}
      onChange={(e) => save.mutate(pick(Number(e.target.value)))}
    >
      {choices.map((day) => (
        <option key={day} value={day}>
          {day}
        </option>
      ))}
    </select>
  );

  return (
    <div className="mt-2 space-y-1">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span>{t('pages.notifications.standard_reminders.monthly_days')}</span>
        {select('first', first, firstDayChoices(), (day) => daysWithFirst(day, shown))}
        <span>{t('pages.notifications.standard_reminders.monthly_days_and')}</span>
        {select('second', second, secondDayChoices(first), (day) => [first, day])}
        <span>{t('pages.notifications.standard_reminders.monthly_days_end')}</span>
        <SavedMark show={save.isSuccess} />
      </p>
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {t('pages.notifications.standard_reminders.monthly_days_hint')}
      </p>
      {save.isError && (
        <p role="alert" className="text-xs text-destructive">
          {t('pages.notifications.standard_reminders.monthly_days_error')}
        </p>
      )}
    </div>
  );
}
