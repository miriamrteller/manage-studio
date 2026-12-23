import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EmailTextKey } from '@shared/index';
import { Button } from '@/components/ui/button';
import { EditEmailSection } from './EditEmailSection';
import { useEditableEmail } from './useEditableEmail';

/**
 * "Edit email text" under an automatic email's switch (owner, 23 Dec 2026: "our defaults will be
 * naturally polite but they can write whatever they want"). The same editor as the emails sent by
 * hand: the message and an optional sign-off; names, dates, amounts and buttons stay locked.
 * Saved with its own Save button and used every time the email goes out.
 */
export function AutomaticEmailWords({ emailKey, hint }: { emailKey: EmailTextKey; hint?: string }) {
  const { t } = useTranslation();
  const ed = useEditableEmail(emailKey);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  return (
    <div className="mt-1 space-y-2">
      <EditEmailSection ed={ed} hint={hint} disabled={state === 'saving'} note={t('email_texts.automatic_note')} />
      {ed.editing && ed.edited && (
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            isLoading={state === 'saving'}
            disabled={state === 'saving' || ed.critical}
            onClick={async () => {
              setState('saving');
              setState((await ed.save()) ? 'saved' : 'error');
            }}
          >
            {t('common.save')}
          </Button>
          {state === 'saved' && <p className="text-xs" role="status">{t('common.saved')}</p>}
          {state === 'error' && (
            <p className="text-xs text-destructive" role="alert">
              {t('email_texts.save_error')}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
