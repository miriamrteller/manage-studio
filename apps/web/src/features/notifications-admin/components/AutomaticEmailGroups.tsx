import { useTranslation } from 'react-i18next';
import { automaticEmailGroupsFor, type AutomaticEmailId } from '@shared/index';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useHasFeature } from '@/hooks/useHasFeature';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { useAutomaticEmails } from '@/features/quotes/hooks/useQuotes';
import {
  AUTOMATIC_EMAIL_KEYS,
  REMINDER_EMAIL_KEYS,
  WORDED_AUTOMATIC_EMAIL_KEYS,
  WORDS_ONLY_EMAIL_KEYS,
  type AutomaticEmailKey,
} from '@/features/quotes/lib/quoteSchemas';
import { ReviewUrlField } from '@/features/quotes/components/AutomaticEmailSettings';
import { AutomaticEmailWords } from '@/features/email-texts/AutomaticEmailWords';
import { friendlyError } from '@/lib/userError';
import { MonthlyReminderDaysField } from './MonthlyReminderDaysField';
import { ClassRemindersSetting } from './ClassRemindersSetting';
import { useHasClassEnrolments } from '@/hooks/useHasClassEnrolments';

type WordsOnlyKey = (typeof WORDS_ONLY_EMAIL_KEYS)[number];
type QuoteKey = (typeof AUTOMATIC_EMAIL_KEYS)[number];

const isIn = <T extends string>(list: readonly T[], key: string): key is T => (list as readonly string[]).includes(key);

/**
 * Notifications › Automatic emails, below the studio's own emails (owner, 24 Dec 2026): one list
 * in groups (Classes, Appointments, Projects, Payments and forms). Which groups and emails a studio
 * sees is set once in packages/shared/src/notifications.ts, from how it works with clients and the
 * features it has on. Each email keeps its switch and its "Edit words".
 */
export function AutomaticEmailGroups() {
  const { t } = useTranslation();
  const modes = useWorkModes();
  const { hasFeature } = useHasFeature();
  const isReleased = useIsReleased();
  const { settings, isLoading, error, toggle } = useAutomaticEmails();
  // Classes unticked but class enrolments still open: the class settings stay.
  const hasClassEnrolments = useHasClassEnrolments(!modes.classes);

  // Emails that reach a studio on their own release day.
  const released = (key: AutomaticEmailId): boolean => {
    if (key === 'appointment_reminder' || key === 'most_paid_line' || key === 'quote_nudge' || key === 'monthly_reminder') {
      if (!isReleased(key)) return false;
    }
    if (isIn(AUTOMATIC_EMAIL_KEYS, key) && !isReleased('automatic_emails_one_place')) return false;
    if (isIn(WORDS_ONLY_EMAIL_KEYS, key)) return isReleased('edit_automatic_emails');
    return true;
  };
  const groups = automaticEmailGroupsFor({ ...modes, has: hasFeature, hasClassEnrolments })
    .map((g) => ({ ...g, keys: g.keys.filter(released) }))
    .filter((g) => g.keys.length > 0);
  if (groups.length === 0) return null;

  const switchLabel = (key: AutomaticEmailKey) =>
    isIn(REMINDER_EMAIL_KEYS, key) ? `pages.notifications.standard_reminders.${key}` : `pages.quotes.automatic.${key}`;
  const worded = (key: QuoteKey) =>
    isIn(WORDED_AUTOMATIC_EMAIL_KEYS, key) && (key === 'quote_nudge' || isReleased('edit_automatic_emails'));

  const row = (key: AutomaticEmailId) => {
    if (key === 'class_emails') {
      return (
        <li key={key}>
          <ClassRemindersSetting />
        </li>
      );
    }
    if (isIn(WORDS_ONLY_EMAIL_KEYS, key)) {
      const wordsKey: WordsOnlyKey = key;
      return (
        <li key={key} className="ps-7">
          <p className="text-sm font-medium">{t(`pages.notifications.standard_reminders.${wordsKey}`)}</p>
          <p className="text-xs text-muted-foreground">{t(`pages.notifications.standard_reminders.${wordsKey}_hint`)}</p>
          <AutomaticEmailWords
            emailKey={wordsKey}
            hint={t(
              wordsKey.endsWith('_confirmation')
                ? 'email_texts.hint_confirmation'
                : wordsKey === 'form_reminder'
                  ? modes.classes
                    ? 'email_texts.hint_form_reminder'
                    : 'email_texts.hint_form_reminder_general'
                  : 'email_texts.hint_locked_consequence',
            )}
          />
        </li>
      );
    }
    const switchKey = key as AutomaticEmailKey;
    if (!settings) return null;
    return (
      <li key={key} className="flex items-start gap-3">
        <input
          id={`automatic-email-${switchKey}`}
          type="checkbox"
          role="switch"
          className="mt-1"
          aria-describedby={`automatic-email-${switchKey}-hint`}
          checked={settings[switchKey]}
          disabled={toggle.isPending}
          onChange={(e) => toggle.mutate({ key: switchKey, enabled: e.target.checked })}
        />
        <div className="flex-1">
          <label htmlFor={`automatic-email-${switchKey}`} className="block text-sm font-medium">
            {t(switchLabel(switchKey))}
          </label>
          <p id={`automatic-email-${switchKey}-hint`} className="text-xs text-muted-foreground">
            {t(`${switchLabel(switchKey)}_hint`)}
          </p>
          {switchKey === 'review_request' && settings.review_request && <ReviewUrlField />}
          {switchKey === 'monthly_reminder' && settings.monthly_reminder && <MonthlyReminderDaysField />}
          {isIn(REMINDER_EMAIL_KEYS, switchKey) && settings[switchKey] && (
            <AutomaticEmailWords emailKey={switchKey} hint={t(`email_texts.hint_${switchKey}`)} />
          )}
          {isIn(AUTOMATIC_EMAIL_KEYS, switchKey) && worded(switchKey) && settings[switchKey] && (
            <AutomaticEmailWords
              emailKey={switchKey as (typeof WORDED_AUTOMATIC_EMAIL_KEYS)[number]}
              hint={t(`email_texts.hint_${switchKey}`)}
            />
          )}
        </div>
      </li>
    );
  };

  return (
    <section aria-labelledby="automatic-email-groups-heading" className="card p-4 space-y-4">
      <div className="space-y-1">
        <h2 id="automatic-email-groups-heading" className="font-semibold">
          {t('pages.notifications.groups.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('pages.notifications.groups.description')}</p>
      </div>
      {isLoading && <p role="status">{t('common.loading')}</p>}
      {error instanceof Error && (
        <div className="alert-error" role="alert">
          {friendlyError(error, t)}
        </div>
      )}
      {groups.map(({ group, keys }) => (
        <section key={group} aria-labelledby={`automatic-email-group-${group}`} className="space-y-2">
          <h3 id={`automatic-email-group-${group}`} className="text-sm font-semibold text-primary">
            {t(`pages.notifications.groups.${group}`)}
          </h3>
          <ul className="space-y-3">{keys.map(row)}</ul>
        </section>
      ))}
    </section>
  );
}
