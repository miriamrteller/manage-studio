import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { copySavedEmail, fetchSavedEmails, stopSavedEmail, type SavedEmail } from '@/features/platform/services/savedEmailService';
import { queryKeys } from '@/lib/queryKeys';
import { languageOf, type Language } from '@shared/i18n/languages';
import { savedEmailIn, savedEmailPage } from '@shared/savedEmails';
import { LanguageButtons } from './LanguageButtons';
import { SavedEmailEditor } from './SavedEmailEditor';
import { SendSavedEmail } from './SendSavedEmail';

type Open = { as: 'see' | 'edit' | 'send'; email: SavedEmail } | { as: 'add' };

/**
 * Platform → Emails to studios, "Saved emails" (owner, 1 Jan 2027): OpalSwift's own emails, to add,
 * look at, copy, and send to Leads or a pasted list. Nothing goes out without the owner's Send.
 */
export function SavedEmails() {
  const { t } = useTranslation();
  const emails = useQuery({ queryKey: queryKeys.platformSavedEmails(), queryFn: fetchSavedEmails });
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  return (
    <section className="space-y-3" aria-labelledby="saved-emails-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="saved-emails-title" className="text-lg font-semibold">{t('platform_emails.saved.title')}</h2>
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen({ as: 'add' })}>{t('platform_emails.saved.add')}</Button>
      </div>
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
                <Progress email={email} />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" aria-label={`${t('platform_emails.see')}: ${email.name}`} onClick={() => setOpen({ as: 'see', email })}>
                  {t('platform_emails.see')}
                </Button>
                <Button type="button" size="sm" variant="outline" aria-label={t('platform_emails.saved.edit_title', { name: email.name })} onClick={() => setOpen({ as: 'edit', email })}>
                  {t('platform_emails.saved.edit')}
                </Button>
                <Button type="button" size="sm" aria-label={t('platform_emails.saved.send_title', { name: email.name })} onClick={() => setOpen({ as: 'send', email })}>
                  {t('platform_emails.saved.send')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {open?.as === 'see' && <SavedEmailDialog saved={open.email} onClose={close} />}
      {open?.as === 'add' && <SavedEmailEditor saved={null} onClose={close} />}
      {open?.as === 'edit' && <SavedEmailEditor saved={open.email} onClose={close} />}
      {open?.as === 'send' && <SendSavedEmail saved={open.email} onClose={close} />}
    </section>
  );
}

/** How far an email has got, and "Stop the rest" while some still wait. */
function Progress({ email }: { email: SavedEmail }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const stop = useMutation({
    mutationFn: () => stopSavedEmail(email.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.platformSavedEmails() }),
  });
  const { sent, waiting, not_sent, unsure } = email.sends;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
      {sent + waiting + not_sent + unsure > 0 && (
        <p>
          {t('platform_emails.saved.progress', { sent, waiting })}
          {not_sent > 0 && ` ${t('platform_emails.saved.not_sent', { count: not_sent })}`}
          {unsure > 0 && ` ${t('platform_emails.saved.unsure', { count: unsure })}`}
        </p>
      )}
      {waiting > 0 && (
        <Button type="button" size="sm" variant="outline" isLoading={stop.isPending} disabled={stop.isPending} onClick={() => stop.mutate()}>
          {t('platform_emails.saved.stop')}
        </Button>
      )}
      <p role="status">{stop.isSuccess && t('platform_emails.saved.stopped', { count: stop.data })}</p>
      {stop.isError && <p role="alert" className="text-destructive">{t('common.try_again')}</p>}
    </div>
  );
}

function SavedEmailDialog({ saved, onClose }: { saved: SavedEmail; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [lang, setLang] = useState<Language>(() => languageOf(i18n.language, 'en'));
  const [copied, setCopied] = useState<'copied' | 'copy_failed' | null>(null);
  const email = savedEmailIn(saved.words, lang);
  if (!email) return null;
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle><bdi>{saved.name}</bdi></DialogTitle>
        </DialogHeader>
        <LanguageButtons
          codes={Object.keys(saved.words) as Language[]}
          value={email.lang}
          onChange={(next) => {
            setLang(next);
            setCopied(null);
          }}
        />
        <p className="text-sm">
          {t('platform_emails.subject')} <bdi className="font-semibold">{email.subject}</bdi>
        </p>
        <iframe title={saved.name} sandbox="" srcDoc={savedEmailPage(email)} className="h-[50vh] w-full rounded border bg-white" />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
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
