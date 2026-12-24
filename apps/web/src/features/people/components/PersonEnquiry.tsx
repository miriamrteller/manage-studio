import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useLeads } from '@/features/crm/hooks/useLeads';
import type { Lead } from '@/features/crm/services/leadService';
import { formatDate, localeFor } from '@shared/format';

/** Pure: the enquiries that became this client (their family, or one of their projects). */
export function enquiriesOf(leads: Lead[], accountId: string | null, projectIds: string[]): Lead[] {
  return leads.filter(
    (lead) =>
      (accountId !== null && lead.converted_account_id === accountId) ||
      (lead.converted_engagement_id !== null && projectIds.includes(lead.converted_engagement_id)),
  );
}

/**
 * The client's enquiry on their page (easy-to-find audit, 24 Dec 2026): what they first asked
 * and when, read from the lead itself (one record, never a copy), with a link to it.
 */
export function PersonEnquiry({ accountId, projectIds }: { accountId: string | null; projectIds: string[] }) {
  const { t, i18n } = useTranslation();
  const { leads } = useLeads();
  const mine = enquiriesOf(leads, accountId, projectIds);
  if (mine.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="font-semibold text-gray-700">{t('pages.people.enquiry_section')}</h3>
      <ul className="space-y-1 text-sm">
        {mine.map((lead) => (
          <li key={lead.id} className="flex flex-wrap gap-x-2">
            <span className="text-gray-500">{formatDate(lead.created_at, localeFor(i18n.language))}</span>
            <span>{lead.interest || lead.note || t('pages.people.enquiry_no_text')}</span>
            <Link to="/admin/leads" className="font-medium underline">
              {t('pages.people.enquiry_open')}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
