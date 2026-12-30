import { useTranslation } from 'react-i18next';
import { PaymentSettingsForm } from '@/features/settings/components/PaymentSettingsForm';

export default function PaymentSettingsPage() {
  const { t } = useTranslation();
  return (
    <div className="p-6">
      <h1 className="sr-only">{t('settings.payments.title')}</h1>
      <PaymentSettingsForm />
    </div>
  );
}
