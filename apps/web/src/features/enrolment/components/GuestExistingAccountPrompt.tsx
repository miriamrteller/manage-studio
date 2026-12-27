import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

interface GuestExistingAccountPromptProps {
  onSignIn: () => void;
  /**
   * The studio already has this email: email it a link straight to payment (bug 24 Dec 2026,
   * nothing may block paying). Missing when the class isn't chosen yet.
   */
  onEmailLink?: () => Promise<void>;
  /** Why the link can't be sent yet (e.g. the child's details are still empty), or null. */
  emailLinkMissing?: string | null;
  email?: string;
}

export function GuestExistingAccountPrompt({
  onSignIn,
  onEmailLink,
  emailLinkMissing,
  email,
}: GuestExistingAccountPromptProps) {
  const { t } = useTranslation();
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');

  if (!onEmailLink) {
    return (
      <div
        className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
        role="status"
      >
        <p>{t('pages.enrolment.existing_email_prompt')}</p>
        <Button type="button" variant="outline" size="sm" onClick={onSignIn}>
          {t('pages.enrolment.guest_sign_in_action')}
        </Button>
      </div>
    );
  }

  if (state === 'sent') {
    return (
      <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm space-y-1" role="status" data-testid="known-email-link-sent">
        <p className="font-medium">{t('pages.enrolment.known_email_sent_title')}</p>
        <p>{t('pages.enrolment.known_email_sent_body', { email: email ?? '' })}</p>
      </div>
    );
  }

  const send = async () => {
    setState('sending');
    try {
      await onEmailLink();
      setState('sent');
    } catch {
      setState('failed');
    }
  };

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm space-y-2" role="status" data-testid="known-email-prompt">
      <p>{t('pages.enrolment.known_email_prompt')}</p>
      {emailLinkMissing && <p className="text-gray-700">{emailLinkMissing}</p>}
      {state === 'failed' && <p className="text-red-700">{t('pages.enrolment.known_email_failed')}</p>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={state === 'sending' || Boolean(emailLinkMissing)}
          onClick={() => void send()}
        >
          {state === 'sending' ? t('common.sending', { defaultValue: 'Sending…' }) : t('pages.enrolment.known_email_send')}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onSignIn}>
          {t('pages.enrolment.guest_sign_in_action')}
        </Button>
      </div>
    </div>
  );
}
