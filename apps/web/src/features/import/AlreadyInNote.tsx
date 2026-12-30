import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { friendlyError } from '@/lib/userError';
import { DateNote } from './TabDatesBox';

/**
 * The tab came in before with other dates: undoing that import first is the way to change them, so
 * nothing is there twice. `question` is asked before the undo.
 */
export function AlreadyInNote({
  swapped = true,
  detail,
  question,
  busy,
  undoing,
  error,
  onUndo,
}: {
  /** The day and month were the other way round; if not, dates with a month's name weren't read. */
  swapped?: boolean;
  detail?: string;
  question: string;
  /** The tab is going in: nothing is undone under it. */
  busy: boolean;
  undoing: boolean;
  error: unknown;
  onUndo: () => void;
}) {
  const { t } = useTranslation();
  return (
    <DateNote
      detail={detail}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          isLoading={undoing}
          onClick={(e) => {
            if (!window.confirm(question)) return;
            // The note goes away with its button: the keyboard stays at the date choice.
            e.currentTarget.closest('fieldset')?.querySelector<HTMLInputElement>('input:checked')?.focus();
            onUndo();
          }}
        >
          {t('import_page.dates.already_in_undo')}
        </Button>
      }
    >
      {t(swapped ? 'import_page.dates.already_in' : 'import_page.dates.already_in_names')}
      {error != null && (
        <span className="mt-1 block text-destructive" role="alert">
          {friendlyError(error, t)}
        </span>
      )}
    </DateNote>
  );
}
