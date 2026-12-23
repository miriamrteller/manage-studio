import { useTranslation } from 'react-i18next';
import { FEATURES } from '@shared/index';
import { useHasFeature } from '@/hooks/useHasFeature';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { useAutomaticEmails } from '@/features/quotes/hooks/useQuotes';
import { REMINDER_EMAIL_KEYS, WORDS_ONLY_EMAIL_KEYS, type AutomaticEmailKey } from '@/features/quotes/lib/quoteSchemas';
import { AutomaticEmailWords } from '@/features/email-texts/AutomaticEmailWords';
import { friendlyError } from '@/lib/userError';

/**
 * Notifications › Automatic emails: the appointment reminder (the day before an appointment
 * booked online) and the "most families have already paid" line in unpaid-place reminders
 * (owner, 23 Dec 2026, from the blog). Each has a switch (on by default) and its own words.
 * Shown to studios that take online bookings / run classes, once each has reached the studio.
 * Then the payment reminders with no switch: only their words can be changed (Edit words,
 * owner 23 Dec 2026); what happens to a place or a payment stays locked in the email.
 */
export function ReminderEmailSettings() {
  const { t } = useTranslation();
  const { hasFeature } = useHasFeature();
  const isReleased = useIsReleased();
  const { settings, isLoading, error, toggle } = useAutomaticEmails();

  const shown: Record<(typeof REMINDER_EMAIL_KEYS)[number], boolean> = {
    appointment_reminder: isReleased('appointment_reminder') && hasFeature(FEATURES.scheduling.clientBooking),
    most_paid_line: isReleased('most_paid_line') && hasFeature(FEATURES.offerings.enrollment),
  };
  const keys = REMINDER_EMAIL_KEYS.filter((key) => shown[key]);
  const wordsShown: Record<(typeof WORDS_ONLY_EMAIL_KEYS)[number], boolean> = {
    unpaid_reminder: hasFeature(FEATURES.offerings.enrollment),
    card_renewal: hasFeature(FEATURES.billing.recurring),
    payment_due_reminder: hasFeature(FEATURES.billing.quotes),
    payment_proof_reminder: true,
    enrolment_confirmation: hasFeature(FEATURES.offerings.enrollment),
    appointment_confirmation: hasFeature(FEATURES.scheduling.clientBooking),
    form_reminder: hasFeature(FEATURES.people.waivers),
  };
  const wordKeys = isReleased('edit_automatic_emails') ? WORDS_ONLY_EMAIL_KEYS.filter((key) => wordsShown[key]) : [];
  if (keys.length === 0 && wordKeys.length === 0) return null;

  return (
    <section aria-labelledby="reminder-emails-heading" className="card p-4 space-y-3">
      <h2 id="reminder-emails-heading" className="font-semibold">{t('pages.notifications.standard_reminders.title')}</h2>
      <p className="text-sm text-muted-foreground">{t('pages.notifications.standard_reminders.description')}</p>
      {isLoading && <p role="status">{t('common.loading')}</p>}
      {error instanceof Error && <div className="alert-error" role="alert">{friendlyError(error, t)}</div>}
      {settings && (
        <ul className="space-y-2">
          {keys.map((key: AutomaticEmailKey) => (
            <li key={key} className="flex items-start gap-3">
              <input
                id={`reminder-email-${key}`}
                type="checkbox"
                role="switch"
                className="mt-1"
                aria-describedby={`reminder-email-${key}-hint`}
                checked={settings[key]}
                disabled={toggle.isPending}
                onChange={(e) => toggle.mutate({ key, enabled: e.target.checked })}
              />
              <div className="flex-1">
                <label htmlFor={`reminder-email-${key}`} className="block text-sm font-medium">
                  {t(`pages.notifications.standard_reminders.${key}`)}
                </label>
                <p id={`reminder-email-${key}-hint`} className="text-xs text-muted-foreground">
                  {t(`pages.notifications.standard_reminders.${key}_hint`)}
                </p>
                {settings[key] && <AutomaticEmailWords emailKey={key as 'appointment_reminder' | 'most_paid_line'} hint={t(`email_texts.hint_${key}`)} />}
              </div>
            </li>
          ))}
          {wordKeys.map((key) => (
            <li key={key} className="ps-7">
              <p className="text-sm font-medium">{t(`pages.notifications.standard_reminders.${key}`)}</p>
              <p className="text-xs text-muted-foreground">{t(`pages.notifications.standard_reminders.${key}_hint`)}</p>
              <AutomaticEmailWords
                emailKey={key}
                hint={t(
                  key.endsWith('_confirmation')
                    ? 'email_texts.hint_confirmation'
                    : key === 'form_reminder'
                      ? 'email_texts.hint_form_reminder'
                      : 'email_texts.hint_locked_consequence',
                )}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
