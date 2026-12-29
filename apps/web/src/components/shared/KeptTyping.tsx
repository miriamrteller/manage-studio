import { useTranslation } from 'react-i18next';
import type { Kept } from '@/hooks/useKeptTyping';

/** "Not saved yet. We kept what you typed last time. Start again", at the top of a form. */
export function KeptTyping({ kept }: { kept: Kept }) {
  const { t } = useTranslation();
  if (!kept.shown) return null;
  return (
    <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      {t('common.kept_typing')}
      <button type="button" className="underline underline-offset-2" onClick={kept.startAgain}>
        {t('common.start_again')}
      </button>
    </p>
  );
}
