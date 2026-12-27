import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

/** Small parts every "Ask about your studio" answer uses. */
export function Loading({ failed }: { failed: boolean }) {
  const { t } = useTranslation();
  return failed ? (
    <p role="alert" className="text-red-700">{t('assistant.studio.failed')}</p>
  ) : (
    <p className="text-gray-600">{t('assistant.studio.loading')}</p>
  );
}

export function FromRecords() {
  const { t } = useTranslation();
  return <p className="text-xs text-gray-600">{t('assistant.studio.from_records')}</p>;
}

export function GoTo({ to, label, onLeave }: { to: string; label: string; onLeave: () => void }) {
  return (
    <Link to={to} onClick={onLeave} className="text-primary underline underline-offset-2">
      {label}
    </Link>
  );
}
