import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { formatDate, localeFor } from '@shared/format';
import { usePersonEmails } from '@/features/notifications/hooks/usePersonEmails';

/**
 * The last emails sent to this client, on their page (easy-to-find audit, 24 Dec 2026), read
 * from the same delivery history as Notifications › History, with a link there for the rest.
 */
export function PersonEmails({ personId }: { personId: string }) {
  const { t, i18n } = useTranslation();
  const { data: emails = [] } = usePersonEmails(personId);
  if (emails.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="font-semibold text-gray-700">{t('pages.people.emails_section')}</h3>
      <ul className="space-y-1 text-sm">
        {emails.map((email) => (
          <li key={email.id} className="flex flex-wrap gap-x-2">
            <span className="text-gray-500">
              {formatDate(email.sent_at ?? email.created_at, localeFor(i18n.language))}
            </span>
            <span>{email.subject || t('pages.people.email_no_subject')}</span>
          </li>
        ))}
      </ul>
      <Link to="/admin/people/notifications" className="text-sm font-medium underline">
        {t('pages.people.emails_all')}
      </Link>
    </section>
  );
}
