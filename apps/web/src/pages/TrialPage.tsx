import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { TrialStopped, TrialWaiver } from '@/features/crm/components/TrialWaiver';

/**
 * /trial?t=<token> — the emailed link for a free trial class asked for on the
 * enquiry form: sign the studio's form to book it (same step the form shows).
 */
export default function TrialPage() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('t') ?? '';
  return (
    <div className="max-w-lg mx-auto py-8 px-4 space-y-4">
      {token ? (
        <TrialWaiver token={token} />
      ) : (
        <TrialStopped message={t('pages.crm.trial.link_expired')} />
      )}
    </div>
  );
}
