import { useTranslation } from 'react-i18next';
import { AlreadyInNote } from '@/features/import/AlreadyInNote';
import { TabDatesBox } from '@/features/import/TabDatesBox';
import type { TabDatesState } from '@/features/import/useTabDates';
import type { useClientDatesIn } from './useClientDatesIn';

/** The date choice of a client tab, and what is in already with the day and month the other way round. */
export function ClientTabDates({
  dates,
  manyTabs,
  busy,
  datesIn: { readBefore, swapped, undo },
}: {
  dates: TabDatesState;
  manyTabs: boolean;
  /** The tab is going in. */
  busy: boolean;
  datesIn: ReturnType<typeof useClientDatesIn>;
}) {
  const { t } = useTranslation();
  return (
    <TabDatesBox dates={dates} manyTabs={manyTabs} busy={busy}>
      {readBefore.length > 0 && (
        <AlreadyInNote
          question={t('clients_import.undo_question')}
          busy={busy}
          undoing={undo.isPending}
          error={undo.error}
          onUndo={() => undo.mutate(readBefore)}
        />
      )}
      {swapped > 0 && <p className="text-gray-600">{t('import_page.dates.projects_here', { count: swapped })}</p>}
    </TabDatesBox>
  );
}
