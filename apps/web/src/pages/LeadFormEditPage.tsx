import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LeadFormSettings } from '@/features/settings/components/LeadFormSettings';

const DEFAULT_BACK = '/admin/leads/get';

/** Where Back and Save go: the page the studio came from, on this site only (never another site). */
export function returnPath(from: string | null): string {
  return from && from.startsWith('/') && !from.startsWith('//') && !from.startsWith('/\\') ? from : DEFAULT_BACK;
}

/**
 * Lead forms → Edit form (/admin/leads/form): every line of the enquiry form, already filled
 * in, and the order of its questions (owner, 24 Dec 2026). The same editor as on Lead settings.
 * Opened from Lead forms or from "Edit this form" on the form itself; Back and Save return there.
 */
export default function LeadFormEditPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const back = returnPath(params.get('from'));
  return (
    <div className="max-w-3xl space-y-4">
      <Link to={back} className="text-sm underline">
        {t('settings.lead_form.back')}
      </Link>
      <LeadFormSettings headingLevel={1} onSaved={() => navigate(back)} />
    </div>
  );
}
