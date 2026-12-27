import { useTranslation } from 'react-i18next';
import { SAVED_SHEET_KEEP_DAYS } from '@shared/savedSheets';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { SAVED_SHEETS_RELEASE } from './SavedSheetsList';

/** The line under an import's file box: we keep a private copy for 30 days (owner, 24 Dec 2026). */
export function SavedSheetUploadNote() {
  const { t } = useTranslation();
  const isReleased = useIsReleased();
  if (!isReleased(SAVED_SHEETS_RELEASE)) return null;
  return <p className="text-sm text-muted-foreground">{t('saved_sheets.upload_note', { days: SAVED_SHEET_KEEP_DAYS })}</p>;
}
