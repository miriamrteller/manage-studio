import { useTranslation } from 'react-i18next';
import { AlreadyInNote } from '@/features/import/AlreadyInNote';
import { TabDatesBox } from '@/features/import/TabDatesBox';
import type { TabDatesState } from '@/features/import/useTabDates';
import type { useOtherWay } from './useOtherWay';

/** The date choice of a money tab, and what is in already with the day and month the other way round. */
export function MoneyTabDates({
  dates,
  manyTabs,
  busy,
  otherWay: { found, undo },
}: {
  dates: TabDatesState;
  manyTabs: boolean;
  /** The tab is going in. */
  busy: boolean;
  otherWay: ReturnType<typeof useOtherWay>;
}) {
  const { t } = useTranslation();
  return (
    <TabDatesBox dates={dates} manyTabs={manyTabs} busy={busy}>
      {!!found?.batchIds.length && (
        <AlreadyInNote
          detail={t('import_page.dates.already_in_receipts')}
          question={t('finance.import.undo_confirm')}
          busy={busy}
          undoing={undo.isPending}
          error={undo.error}
          onUndo={() => undo.mutate(found.batchIds)}
        />
      )}
      {!!found?.withReceipt && <p className="text-gray-600">{t('import_page.dates.have_receipts', { count: found.withReceipt })}</p>}
    </TabDatesBox>
  );
}
