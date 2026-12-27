import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Mail, Phone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { useStudioContact } from '@/hooks/useStudioContact';
import { currentStudioDisplayName } from '@/lib/studioDisplayName';

type SendState = 'idle' | 'sending' | 'sent' | 'failed';

interface LinkStoppedBoxProps {
  /**
   * The old link can still ask for a new one (a signed link that ran out): shows
   * "Email me a new link". The new link always goes to the email on the studio's record.
   * Left out when nothing is known about the link (a link that was replaced or removed).
   */
  onSendNew?: () => Promise<void>;
  /** Words shown once the new link is on its way, when a page has more to say (the photo shop). */
  sentText?: string;
  /** Anything more the page offers, such as "Sign in" or "See what's on offer". */
  children?: ReactNode;
}

/**
 * One polite box for every client link that has stopped working: pay, quote, class payment,
 * photo order, a removed package, the photo shop (bug 24 Dec 2026: an old or broken link said
 * only "This link is not valid." and left the client stuck). What happened, "Email me a new
 * link" when the link can still ask for one, and how to reach the studio.
 */
export function LinkStoppedBox({ onSendNew, sentText, children }: LinkStoppedBoxProps) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const contact = useStudioContact();
  const studio = tenant ? currentStudioDisplayName(tenant) : '';
  const [state, setState] = useState<SendState>('idle');

  const sendNew = () => {
    if (!onSendNew) return;
    setState('sending');
    onSendNew()
      .then(() => setState('sent'))
      .catch(() => setState('failed'));
  };

  return (
    <section
      className="mx-auto max-w-md space-y-3 rounded-lg border border-border bg-card p-6 text-center"
      data-testid="link-stopped"
    >
      <h1 className="text-lg font-semibold">{t('link_stopped.title')}</h1>
      {state === 'sent' ? (
        <p className="text-sm" role="status">{sentText ?? t('link_stopped.sent')}</p>
      ) : (
        <p className={state === 'failed' ? 'text-sm text-error' : 'text-sm text-muted-foreground'} role="alert">
          {state === 'failed'
            ? t('link_stopped.failed')
            : onSendNew
              ? t('link_stopped.body_resend')
              : studio
                ? t('link_stopped.body_ask', { studio })
                : t('link_stopped.body_ask_generic')}
        </p>
      )}
      {onSendNew && state !== 'sent' && (
        <Button onClick={sendNew} disabled={state === 'sending'}>
          {state === 'sending' ? t('link_stopped.sending') : t('link_stopped.send_new')}
        </Button>
      )}
      {(contact.email || contact.phone) && (
        <div className="space-y-1 pt-1 text-sm">
          <p className="font-medium">
            {studio ? t('link_stopped.contact', { studio }) : t('link_stopped.contact_generic')}
          </p>
          <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1">
            {contact.email && (
              <li className="flex items-center gap-1">
                <Mail aria-hidden className="h-4 w-4 shrink-0" />
                <a href={`mailto:${contact.email}`} dir="ltr" className="underline">{contact.email}</a>
              </li>
            )}
            {contact.phone && (
              <li className="flex items-center gap-1">
                <Phone aria-hidden className="h-4 w-4 shrink-0" />
                <a href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`} dir="ltr" className="underline">
                  {contact.phone}
                </a>
              </li>
            )}
          </ul>
        </div>
      )}
      {children}
    </section>
  );
}
