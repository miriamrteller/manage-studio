import { useTranslation } from 'react-i18next';
import { LeadFormSettings } from '@/features/settings/components/LeadFormSettings';
import { LeadDigestSetting } from '@/features/settings/components/LeadDigestSetting';
import { LeadThankYouSetting } from '@/features/settings/components/LeadThankYouSetting';
import { ClientSourcesSettings } from '@/features/client-sources/ClientSourcesSettings';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';

/**
 * Leads → Enquiry settings (/admin/leads/settings): the questions on the enquiry form, the
 * thank-you email to new sign-ups, the daily follow-up email and where clients come from. Was the
 * Leads section of Settings.
 */
export default function LeadSettingsPage() {
  const { t } = useTranslation();
  const cameFromOn = useIsReleased()('came_from');
  return (
    <div className="max-w-3xl space-y-10">
      <h1 className="text-3xl font-bold">{t('nav.tab.lead_settings')}</h1>
      <LeadFormSettings />
      <hr className="border-gray-200" />
      <LeadThankYouSetting />
      <hr className="border-gray-200" />
      <LeadDigestSetting />
      {cameFromOn && (
        <>
          <hr className="border-gray-200" />
          <ClientSourcesSettings />
        </>
      )}
    </div>
  );
}
