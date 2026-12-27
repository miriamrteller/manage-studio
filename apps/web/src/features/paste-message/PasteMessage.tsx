import { useCallback, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { isDevStudioPickerOn } from '@/lib/devStudioPicker';
import { languageOf } from '@shared/i18n/languages';
import {
  MESSAGE_READ_MAX_CHARS,
  PASTE_MESSAGE_ON_LIVE,
  type MessageReadChoice,
  type MessageReadForm,
  type MessageReading,
} from '@shared/messageReading';
import { PASTE_MESSAGE_RELEASE, readPastedMessage } from './pasteMessageService';

type Status = 'closed' | 'open' | 'reading' | 'filled' | 'not_read' | 'daily_limit' | 'unavailable';

/**
 * "Paste a message" at the top of a window that adds someone (owner, 23 Dec 2026): the studio
 * pastes a WhatsApp message or email, the AI reads it and `onReading` fills the fields. The
 * window keeps its own Save; nothing is saved or sent here. It sits inside the window's form, so
 * it has no <form> of its own and every button is type="button".
 *
 * `showOther`: the window has no Notes, so anything else in the message is shown here, to read.
 */
export function PasteMessage({
  form,
  choices,
  showOther = false,
  onReading,
}: {
  form: MessageReadForm;
  choices?: readonly MessageReadChoice[];
  showOther?: boolean;
  onReading: (reading: MessageReading) => void;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  // Dev website only until it has been tried there (PASTE_MESSAGE_ON_LIVE).
  const released = useIsReleased()(PASTE_MESSAGE_RELEASE) && (PASTE_MESSAGE_ON_LIVE || isDevStudioPickerOn());
  const [status, setStatus] = useState<Status>('closed');
  const [text, setText] = useState('');
  const [other, setOther] = useState<string | null>(null);

  const read = async () => {
    setStatus('reading');
    const result = await readPastedMessage({ text, form, language: languageOf(i18n.language), choices });
    if (!result.ok) {
      setStatus(result.reason);
      return;
    }
    onReading(result.reading);
    setOther(result.reading.other);
    setText('');
    setStatus('filled');
  };

  if (!released) return null;

  if (status === 'closed' || status === 'filled') {
    return (
      <div className="space-y-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setStatus('open')}>
          {t('paste_message.button')}
        </Button>
        {status === 'filled' && (
          <div role="status" className="rounded-md border border-primary/40 bg-primary/5 p-2 text-sm space-y-1">
            <p>{t('paste_message.filled')}</p>
            {showOther && other && (
              <p>
                <span className="font-medium">{t('paste_message.also_in_message')}</span> {other}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  const reading = status === 'reading';
  const problem = status === 'not_read' || status === 'daily_limit' || status === 'unavailable' ? status : null;
  return (
    <div className="rounded-md border border-border p-3 space-y-2">
      <label htmlFor={`${id}-text`} className="block text-sm font-medium">
        {t('paste_message.label')}
      </label>
      <Textarea
        id={`${id}-text`}
        rows={5}
        value={text}
        maxLength={MESSAGE_READ_MAX_CHARS}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('paste_message.placeholder')}
        disabled={reading}
      />
      <p className="text-xs text-muted-foreground">{t('paste_message.note')}</p>
      {problem && (
        <p role="alert" className="text-sm text-amber-800">
          {t(`paste_message.${problem}`)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="primary"
          size="sm"
          isLoading={reading}
          disabled={reading || text.trim().length < 3}
          onClick={() => void read()}
        >
          {reading ? t('paste_message.reading') : t('paste_message.fill')}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={reading} onClick={() => setStatus('closed')}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}

/**
 * Which fields were just filled from a message, so they show a coloured edge until the studio
 * changes them. `edge(key)` is the class to add; `changed(key)` takes the edge off.
 */
export function useFilledFromMessage() {
  const [filled, setFilled] = useState<ReadonlySet<string>>(new Set());
  const mark = useCallback((keys: readonly string[]) => setFilled(new Set(keys)), []);
  const changed = useCallback(
    (key: string) =>
      setFilled((current) => {
        if (!current.has(key)) return current;
        const next = new Set(current);
        next.delete(key);
        return next;
      }),
    [],
  );
  const edge = useCallback((key: string) => (filled.has(key) ? 'border-primary ring-1 ring-primary' : ''), [filled]);
  return { mark, changed, edge };
}
