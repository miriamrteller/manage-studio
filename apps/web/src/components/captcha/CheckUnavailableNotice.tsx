import { useTranslation } from 'react-i18next';

/**
 * Shown when Cloudflare's security check can't load on this network (an internet filter
 * or network blocks it). Says so in plain words; the form still works (owner rule
 * 24 Dec 2026: everything works behind filters, never a button that can't be pressed).
 */
export function CheckUnavailableNotice() {
  const { t } = useTranslation();
  return (
    <p className="text-sm text-gray-700" role="status">
      {t('common.check_unavailable')}
    </p>
  );
}
