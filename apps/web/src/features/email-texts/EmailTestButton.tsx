import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { sendEmailTextTest, type EmailTestResult } from './emailTextService';
import type { EditableEmail } from './useEditableEmail';

export const EMAIL_TEST_BUTTON_RELEASE = 'email_test_button';

/**
 * "Send a test email to me" beside "Edit email text" (owner, 29 Dec 2026: "every email should have
 * a test button"; "it should clearly say what is doing"). Sends the words as typed, saved or not,
 * in the language the studio uses the app in, to the signed-in admin only. Receipt emails have
 * their own test in Receipt settings.
 */
export function EmailTestButton({ ed, disabled }: { ed: EditableEmail; disabled?: boolean }) {
  const { t } = useTranslation();
  const released = useIsReleased()(EMAIL_TEST_BUTTON_RELEASE);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<EmailTestResult | null>(null);
  if (!released || !ed.key) return null;
  const key = ed.key;

  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        isLoading={sending}
        disabled={disabled || sending}
        onClick={async () => {
          setSending(true);
          setResult(null);
          setResult(await sendEmailTextTest({ email_key: key, lang: ed.lang, words: ed.words }));
          setSending(false);
        }}
      >
        {t('email_texts.test.button')}
      </Button>
      <p className="text-xs text-muted-foreground">{t('email_texts.test.note')}</p>
      {result && (
        <p role="status" className={result.ok ? 'text-xs text-emerald-700' : 'text-xs text-destructive'}>
          {result.ok
            ? t('email_texts.test.sent', { email: result.to })
            : t(result.reason === 'daily_limit' ? 'email_texts.test.limit' : 'email_texts.test.failed')}
        </p>
      )}
    </div>
  );
}
