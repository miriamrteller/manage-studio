import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Mail, Phone } from 'lucide-react';
import { WhatsAppButton } from '@/components/ui/whatsapp-button';
import { EmailClientsDialog } from './EmailClientsDialog';

const PILL =
  'inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--border-hairline)] text-sm whitespace-nowrap text-[var(--color-text-primary)] hover:bg-[var(--tint-primary-05)] focus-visible:outline-2 outline-offset-2';

/**
 * Call, WhatsApp and Email, the same three buttons wherever one client or lead is open (owner,
 * 29 Dec 2026: every action where someone looks for it). Only what the studio has shows: no phone,
 * no Call or WhatsApp. Email opens OpalSwift's own window, so the email goes out from the studio.
 */
export function ContactButtons({
  name,
  phone,
  email,
  personIds,
  iconsOnly = false,
}: {
  name: string;
  phone: string | null | undefined;
  email: string | null | undefined;
  /** The clients the email is for; a lead has none yet and is written to by address. */
  personIds?: string[];
  /** In a row of a list: the three icons, their words read out and shown on hover. */
  iconsOnly?: boolean;
}) {
  const { t } = useTranslation();
  const [emailing, setEmailing] = useState(false);
  const canEmail = Boolean(email) || Boolean(personIds?.length);
  if (!phone && !canEmail) return null;
  const pill = iconsOnly ? `${PILL} px-2 py-1.5` : `${PILL} px-3 py-1`;
  return (
    <>
      <div className={`flex flex-wrap ${iconsOnly ? 'mt-2 gap-1' : 'gap-2'}`} role="group" aria-label={t('client_actions.contact.group_label', { name })}>
        {phone && (
          <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className={pill} aria-label={t('client_actions.contact.call_named', { name })} title={t('client_actions.contact.call')}>
            <Phone className="h-4 w-4" aria-hidden />
            {!iconsOnly && t('client_actions.contact.call')}
          </a>
        )}
        {phone && <WhatsAppButton phoneNumber={phone} name={name} variant={iconsOnly ? 'icon' : 'outline'} className={pill} />}
        {canEmail && (
          <button type="button" className={pill} aria-label={t('client_actions.contact.email_named', { name })} onClick={() => setEmailing(true)}>
            <Mail className="h-4 w-4" aria-hidden />
            {!iconsOnly && t('client_actions.email.button')}
          </button>
        )}
      </div>
      {emailing && (
        <EmailClientsDialog
          target={personIds?.length ? { kind: 'people', personIds } : { kind: 'leads', emails: [email!] }}
          onClose={() => setEmailing(false)}
        />
      )}
    </>
  );
}
