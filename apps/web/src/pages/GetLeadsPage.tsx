import { Link } from 'react-router-dom';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useTranslation } from 'react-i18next';
import { FirstLeadsChecklist } from '@/features/crm/components/FirstLeadsChecklist';
import { GetLeadsPanel } from '@/features/crm/components/GetLeadsPanel';
import { useLeads } from '@/features/crm/hooks/useLeads';

/** Admin → Leads → Get leads (/admin/leads/get): links, embed, QR, forms and help. */
export default function GetLeadsPage() {
  const { t } = useTranslation();
  // Wording for studios without classes (owner, 24 Dec 2026: no class words where there are none).
  const { classes } = useWorkModes();
  const { leads, isLoading } = useLeads();
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">{t('pages.crm.tabs.get_leads')}</h1>
      {!isLoading && <FirstLeadsChecklist leadCount={leads.length} />}
      <div id="get-leads">
        <GetLeadsPanel showTitle={false} />
      </div>
      <section aria-labelledby="get-leads-more" className="space-y-2">
        <h2 id="get-leads-more" className="text-xl font-semibold">
          {t('pages.crm.tabs.more_title')}
        </h2>
        <ul className="space-y-2">
          <li>
            <Link to="/admin/leads/forms" className="font-medium underline">
              {t('pages.crm.named_forms.title')}
            </Link>
            <p className="text-sm text-muted-foreground">{t(classes ? 'pages.crm.tabs.forms_hint' : 'pages.crm.tabs.forms_hint_general')}</p>
          </li>
          <li>
            <Link to="/admin/leads/help" className="font-medium underline">
              {t('pages.crm.help.link')}
            </Link>
            <p className="text-sm text-muted-foreground">{t('pages.crm.tabs.help_hint')}</p>
          </li>
        </ul>
      </section>
    </div>
  );
}
