import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { copySavedEmail, fetchSavedEmails, type SavedEmail } from '@/features/platform/services/savedEmailService';
import { queryKeys } from '@/lib/queryKeys';
import { LANGUAGES, languageOf, type Language } from '@shared/i18n/languages';
import { savedEmailIn, savedEmailPage } from '@shared/savedEmails';

/**
 * Platform → Emails to studios, "Saved emails" (owner, 1 Jan 2027): OpalSwift's own emails, to look
 * at and copy into a new message. Nothing is sent from here.
 */
export function SavedEmails() {
  const { t } = useTranslation();
  const emails = useQuery({ queryKey: queryKeys.platformSavedEmails(), queryFn: fetchSavedEmails });
  const [open, setOpen] = useState<SavedEmail | null>(null);
  return (
    <section className="space-y-3" aria-labelledby="saved-emails-title">
      <h2 id="saved-emails-title" className="text-lg font-semibold">{t('platform_emails.saved.title')}</h2>
      <p className="text-sm text-muted-foreground">{t('platform_emails.saved.intro')}</p>
      {emails.isLoading && <p role="status">{t('common.loading')}</p>}
      {emails.isError && (
        <div role="alert" className="space-y-2">
          <p className="text-destructive">{t('platform_emails.saved.load_failed')}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void emails.refetch()}>{t('common.try_again')}</Button>
        </div>
      )}
      {emails.data?.length === 0 && <p className="text-sm">{t('platform_emails.saved.none')}</p>}
      {!!emails.data?.length && (
        <ul className="divide-y rounded-lg border border-border">
          {emails.data.map((email) => (
            <li key={email.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div>
                <p className="font-semibold"><bdi>{email.name}</bdi></p>
                {email.welcome && (
                  <p className="text-sm text-muted-foreground">
                    {t(`platform_emails.saved.${email.welcome.enabled ? 'welcome_on' : 'welcome_off'}`, {
                      given: email.welcome.given,
                      places: email.welcome.places,
                    })}
                  </p>
                )}
              </div>
              <Button type="button" size="sm" variant="outline" aria-label={`${t('platform_emails.see')}: ${email.name}`} onClick={() => setOpen(email)}>
                {t('platform_emails.see')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {open && <SavedEmailDialog saved={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function SavedEmailDialog({ saved, onClose }: { saved: SavedEmail; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [lang, setLang] = useState<Language>(() => languageOf(i18n.language, 'en'));
  const [copied, setCopied] = useState<'copied' | 'copy_failed' | null>(null);
  const email = savedEmailIn(saved.words, lang);
  if (!email) return null;
  const languages = LANGUAGES.filter((l) => saved.words[l.code]);
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle><bdi>{saved.name}</bdi></DialogTitle>
        </DialogHeader>
        {languages.length > 1 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('platform_emails.language')}>
            {languages.map((l) => (
              <Button
                key={l.code}
                type="button"
                size="sm"
                variant={l.code === email.lang ? 'default' : 'outline'}
                aria-pressed={l.code === email.lang}
                onClick={() => {
                  setLang(l.code);
                  setCopied(null);
                }}
              >
                <span lang={l.code}>{l.nativeName}</span>
              </Button>
            ))}
          </div>
        )}
        <p className="text-sm">
          {t('platform_emails.subject')} <bdi className="font-semibold">{email.subject}</bdi>
        </p>
        <iframe title={saved.name} sandbox="" srcDoc={savedEmailPage(email)} className="h-[50vh] w-full rounded border bg-white" />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            onClick={() => void copySavedEmail(email.html).then((ok) => setCopied(ok ? 'copied' : 'copy_failed'))}
          >
            {t('platform_emails.saved.copy')}
          </Button>
          <p role="status" className={`text-sm ${copied === 'copy_failed' ? 'text-destructive' : ''}`}>
            {copied && t(`platform_emails.saved.${copied}`)}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
