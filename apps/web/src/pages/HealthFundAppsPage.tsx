import { Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { HealthFundSettings } from '@/features/health-fund/components/HealthFundSettings';
import { useHealthFundAvailable } from '@/features/health-fund/hooks/useHealthFundApps';
import { useFeatureGate } from '@/hooks/useFeatureGate';

/** Classes > Health fund apps (/admin/classes/health-funds). Sports or fitness studios only. */
export default function HealthFundAppsPage() {
  const { t } = useTranslation();
  const { isLoading } = useFeatureGate();
  const available = useHealthFundAvailable();
  if (isLoading) return null;
  if (!available) return <Navigate to="/admin/classes" replace />;
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-3xl font-bold">{t('health_fund.settings.title')}</h1>
      <HealthFundSettings />
    </div>
  );
}
