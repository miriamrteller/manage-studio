import { useEffect, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { SavedMark } from '@/components/ui/saved-mark';
import { useSavedField, type SaveAnswer, type SavedFieldStatus } from '@/hooks/useSavedField';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

/** Pure: a whole email, as the database checks it (and a two-letter ending, so "a@b.c" waits). */
export function isWholeEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

/** What the row around the field needs to know: whether its email can be used, and how to save it now. */
export interface EmailFieldState {
  text: string;
  status: SavedFieldStatus;
  save: () => Promise<boolean>;
}

/**
 * A client's email that saves itself (owner, 29 Dec 2026). Leave the field, press Enter or the
 * tick, or just stop typing: it saves and says "✓ Saved". What can't be saved yet stays, with why.
 * Nothing is ever sent from here.
 */
export function SavedEmailField({
  label,
  saved,
  draftKey,
  onSave,
  disabled = false,
  emptyNote,
  incompleteNote,
  onState,
}: {
  label: string;
  saved: string;
  draftKey: string;
  /** Saves it. Not ok: `reason` is the sentence to show under the field. */
  onSave: (email: string) => Promise<SaveAnswer>;
  disabled?: boolean;
  /** Shown under an empty field, when an email is needed for something here. */
  emptyNote?: string;
  /** Shown under half an email. */
  incompleteNote?: string;
  onState?: (state: EmailFieldState) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const field = useSavedField({ saved, draftKey, isComplete: isWholeEmail, onSave });
  const { text, status, save } = field;

  useEffect(() => {
    onState?.({ text, status, save });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- told only when the field itself changes
  }, [text, status, save]);

  const wrong = status === 'refused' || status === 'failed';
  const note =
    status === 'refused'
      ? field.reason
      : status === 'failed'
        ? t('common.save_later')
        : status === 'incomplete'
          ? incompleteNote ?? t('common.email_incomplete')
          : status === 'empty'
            ? emptyNote
            : null;
  const canPressTick = status === 'typing' || status === 'failed';

  return (
    <div>
      <div className="mb-1 flex items-end justify-between gap-2 text-xs text-gray-600">
        <label htmlFor={id}>{label}</label>
        <SavedMark show={status === 'saved'} />
      </div>
      <span className="relative block" dir="ltr">
        <input
          id={id}
          type="email"
          inputMode="email"
          autoComplete="off"
          dir="ltr"
          className={`form-input w-full ${wrong ? '!border-destructive' : ''} ${canPressTick ? 'pe-12' : ''}`}
          value={text}
          disabled={disabled}
          aria-invalid={status === 'refused' || undefined}
          aria-describedby={note ? `${id}-note` : undefined}
          onChange={(e) => field.onChange(e.target.value)}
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
            className="absolute inset-y-1 right-1 inline-flex w-10 items-center justify-center rounded bg-primary text-primary-foreground"
            aria-label={t('common.save_field', { field: label })}
            onClick={() => void save()}
          >
            <Check className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </span>
      {note && (
        <p
          id={`${id}-note`}
          role={wrong ? 'alert' : undefined}
          className={`mt-1 text-xs ${wrong ? 'text-destructive' : status === 'incomplete' ? 'text-amber-800' : 'text-gray-600'}`}
        >
          {note}
        </p>
      )}
    </div>
  );
}
