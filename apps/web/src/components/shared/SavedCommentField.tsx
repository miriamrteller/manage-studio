import { useEffect, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { RECEIPT_COMMENT_MAX } from '@shared/receiptComment';
import { SavedMark } from '@/components/ui/saved-mark';
import { useSavedField } from '@/hooks/useSavedField';

/** What the row around the field needs: the studio's own comment, and how to save it now. */
export interface CommentFieldState {
  /**
   * What to make the receipt with. Left out while the wording it starts with is untouched: the server
   * writes that same wording as it makes it, in the language and with the details chosen by then.
   */
  own?: string;
  save: () => Promise<boolean>;
}

/**
 * The comment on a receipt, before it is made (owner, 29 Dec 2026): starts filled in, can be
 * changed, and saves itself like every other field here. Emptied, it goes back to the wording it
 * started with. What is shown is what the receipt says.
 */
export function SavedCommentField({
  stored,
  start,
  draftKey,
  onSave,
  disabled = false,
  onState,
}: {
  /** The studio's own wording, once saved. */
  stored: string | null | undefined;
  /** The wording it starts with. */
  start: string;
  draftKey: string;
  onSave: (comment: string | null) => Promise<void>;
  disabled?: boolean;
  onState?: (state: CommentFieldState) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const own = stored?.trim() || '';
  const field = useSavedField({
    saved: own || start,
    draftKey,
    isComplete: () => true,
    exact: true,
    onSave: async (value) => {
      await onSave(value === '' || value === start ? null : value);
      return { ok: true };
    },
  });
  const { text, status, save } = field;
  const shown = text.trim() || start;

  useEffect(() => {
    onState?.({ own: shown === start && !own ? undefined : shown, save });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- told only when the field itself changes
  }, [shown, start, own, save]);

  const canPressTick = status === 'typing' || status === 'failed';
  return (
    <div>
      <div className="mb-1 flex items-end justify-between gap-2 text-xs text-gray-600">
        <label htmlFor={id}>{t('finance.receipt_comment.label')}</label>
        <SavedMark show={status === 'saved' && own !== '' && own !== start} />
      </div>
      <span className="relative block">
        {/* Two lines, so on a phone the whole comment is seen. Never more than one paragraph. */}
        <textarea
          id={id}
          rows={2}
          dir="auto"
          autoComplete="off"
          maxLength={RECEIPT_COMMENT_MAX}
          className={`form-input block w-full resize-none ${canPressTick ? 'pe-12' : ''}`}
          value={text}
          disabled={disabled}
          onChange={(e) => field.onChange(e.target.value.replace(/\s*\n\s*/g, ' '))}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void save();
            }
          }}
        />
        {canPressTick && !disabled && (
          <button
            type="button"
            className="absolute inset-y-1 end-1 inline-flex w-10 items-center justify-center rounded bg-primary text-primary-foreground"
            aria-label={t('common.save_field', { field: t('finance.receipt_comment.label') })}
            onClick={() => void save()}
          >
            <Check className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </span>
      {status === 'failed' && (
        <p className="mt-1 text-xs text-destructive" role="alert">
          {t('common.save_later')}
        </p>
      )}
    </div>
  );
}
