import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';

/** "✓ Saved" beside a field that saves itself (useSavedField). Read out when it appears. */
export function SavedMark({ show }: { show: boolean }) {
  const { t } = useTranslation();
  return (
    <span role="status" className="inline-flex min-h-4 items-center gap-1 text-xs font-semibold text-success">
      {show && (
        <>
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          {t('common.saved_mark')}
        </>
      )}
    </span>
  );
}
