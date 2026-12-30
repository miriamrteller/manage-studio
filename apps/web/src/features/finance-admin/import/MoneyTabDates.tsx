import { useTranslation } from 'react-i18next';
import { AlreadyInNote } from '@/features/import/AlreadyInNote';
import { TabDatesBox } from '@/features/import/TabDatesBox';
import type { TabDatesState } from '@/features/import/useTabDates';
import type { useOtherWay } from './useOtherWay';

/** The date choice of a money tab, and what is in already with other dates. */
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
  const imports = found?.imports ?? [];
  // Asked before an undo: each import by name, with how much of it goes and what this tab can't bring back.
  const question = [
    ...imports.map(({ fileName, sheetName, rows, notInTab }) =>
      [
        t('import_page.dates.undo_rows', { count: rows, name: sheetName ? `${fileName}, ${sheetName}` : fileName }),
        ...(notInTab ? [t('import_page.dates.undo_not_here', { count: notInTab })] : []),
      ].join(' '),
    ),
    t('finance.import.undo_confirm'),
  ].join('\n\n');
  return (
    <TabDatesBox dates={dates} manyTabs={manyTabs} busy={busy}>
      {imports.length > 0 && (
        <AlreadyInNote
          swapped={imports.some((i) => i.swapped)}
          detail={t('import_page.dates.already_in_receipts')}
          question={question}
          busy={busy}
          undoing={undo.isPending}
          error={undo.error}
          onUndo={() => undo.mutate(imports.map((i) => i.id))}
        />
      )}
      {!!found?.withReceipt && <p className="text-gray-600">{t('import_page.dates.have_receipts', { count: found.withReceipt })}</p>}
    </TabDatesBox>
  );
}
