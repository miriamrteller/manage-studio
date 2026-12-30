import { useTranslation } from 'react-i18next';
import { InvoicingSettingsForm } from '@/features/settings/components/InvoicingSettingsForm';

export default function InvoicingSettingsPage() {
  const { t } = useTranslation();
  return (
    <div className="p-6">
      <h1 className="sr-only">{t('settings.invoicing.title')}</h1>
      <InvoicingSettingsForm />
    </div>
  );
}
