import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ScrollBox } from '@/components/ui/scroll-box';
import { Textarea } from '@/components/ui/textarea';
import {
  checkSavedEmailPeople,
  sendSavedEmail,
  sendSavedEmailTest,
  startSavedEmails,
  type ListedState,
  type SavedEmail,
} from '@/features/platform/services/savedEmailService';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { queryKeys } from '@/lib/queryKeys';
import { languageOf, type Language } from '@shared/i18n/languages';
import { parsePastedPeople, savedEmailAd, savedEmailIn } from '@shared/savedEmails';
import { LanguageButtons } from './LanguageButtons';
import { OwnerTestButton } from './OwnerTestButton';

const MOST_PASTED = 500;

/** Send a saved email: who gets it, how it looks, a test, then Send. */
export function SendSavedEmail({ saved, onClose }: { saved: SavedEmail; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [lang, setLang] = useState<Language>(() => languageOf(i18n.language, 'en'));
  const [to, setTo] = useState<'leads' | 'paste'>('leads');
  const [pasted, setPasted] = useState('');
  const [agreed, setAgreed] = useState(false);
  const email = savedEmailIn(saved.words, lang);
  const { people, wrong } = parsePastedPeople(pasted);
  const kept = useKeptTyping({
    key: `saved-email-people:${saved.id}`,
    values: { to, pasted },
    restore: (v) => {
      setTo(v.to);
      setPasted(v.pasted);
    },
  });
  const check = useMutation({ mutationFn: () => checkSavedEmailPeople(saved.id, to === 'leads' ? null : people) });
  const refresh = () => qc.invalidateQueries({ queryKey: queryKeys.platformSavedEmails() });
  const list = check.data?.people ?? [];
  const count = (state: ListedState) => list.filter((p) => p.state === state).length;
  // Leads never asked are only counted: a tick here is for people the owner knows agreed.
  const askAgreed = to === 'paste' && count('new') > 0;
  const going = list.filter((p) => p.state === 'agreed' || (askAgreed && agreed && p.state === 'new'));
  // A second press before the button goes grey does nothing.
  const pressed = useRef(false);
  const send = useMutation({
    mutationFn: () => {
      const chosen = going.map((p) => ({ email: p.address, name: p.name }));
      return sendSavedEmail(saved.id, email?.lang ?? lang, to === 'leads' ? null : chosen, askAgreed && agreed ? t('platform_emails.saved.agreed') : null);
    },
    onSuccess: () => {
      kept.done();
      void refresh();
      // Not waited for: what doesn't go now goes with the next hourly run.
      startSavedEmails().then(refresh, (err: unknown) => console.warn('saved emails: they go with the next hourly run', err));
    },
    onSettled: () => {
      pressed.current = false;
    },
  });
  if (!email) return null;
  const changed = () => {
    check.reset();
    send.reset();
    setAgreed(false);
  };
  const ad = savedEmailAd(email, check.data?.sender ?? {}, `${window.location.origin}/unsubscribe`);
  const left: Array<[string, number]> = [
    ['out_already', count('already')],
    ['out_stopped', count('stopped')],
    ['out_new', askAgreed && agreed ? 0 : count('new')],
  ];
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('platform_emails.saved.send_title', { name: saved.name })}</DialogTitle>
        </DialogHeader>
        {send.isSuccess ? (
          <>
            <p role="status" className="alert-success">{t('platform_emails.saved.on_the_way', { count: send.data })}</p>
            <Button type="button" onClick={onClose}>{t('common.close')}</Button>
          </>
        ) : (
          <div className="space-y-4">
            <KeptTyping kept={kept} />
            <LanguageButtons codes={Object.keys(saved.words) as Language[]} value={email.lang} onChange={setLang} />
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t('platform_emails.saved.to_legend')}</legend>
              {(['leads', 'paste'] as const).map((value) => (
                <label key={value} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="saved-email-to"
                    checked={to === value}
                    onChange={() => {
                      setTo(value);
                      changed();
                    }}
                  />
                  {t(`platform_emails.saved.to_${value}`)}
                </label>
              ))}
            </fieldset>
            {to === 'paste' && (
              <div className="space-y-1">
                <label htmlFor="saved-email-paste" className="text-sm font-medium">{t('platform_emails.saved.paste_label')}</label>
                <Textarea
                  id="saved-email-paste"
                  dir="ltr"
                  rows={5}
                  placeholder="Dana <dana@example.com>"
                  value={pasted}
                  aria-describedby="saved-email-paste-hint"
                  onChange={(e) => {
                    setPasted(e.target.value);
                    changed();
                  }}
                />
                <p id="saved-email-paste-hint" className="text-sm text-muted-foreground">{t('platform_emails.saved.paste_hint')}</p>
                {wrong.length > 0 && (
                  <p className="text-sm text-destructive">{t('platform_emails.saved.paste_wrong', { list: wrong.slice(0, 5).join(' · ') })}</p>
                )}
                {people.length > MOST_PASTED && <p className="text-sm text-destructive">{t('platform_emails.saved.paste_many', { max: MOST_PASTED })}</p>}
              </div>
            )}
            {!check.data && (
              <Button
                type="button"
                variant="outline"
                isLoading={check.isPending}
                disabled={check.isPending || (to === 'paste' && (people.length === 0 || people.length > MOST_PASTED))}
                onClick={() => check.mutate()}
              >
                {t('platform_emails.saved.check')}
              </Button>
            )}
            {check.isError && <p role="alert" className="text-sm text-destructive">{t('platform_emails.saved.check_failed')}</p>}
            {check.data && (
              <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
                <p role="status" className="font-semibold">{t('platform_emails.saved.will_get', { count: going.length })}</p>
                {left.map(([key, n]) => n > 0 && <p key={key}>{t(`platform_emails.saved.${key}`, { count: n })}</p>)}
                {askAgreed && (
                  <div className="space-y-1">
                    <label className="flex items-start gap-2">
                      <Checkbox className="mt-1" checked={agreed} onCheckedChange={setAgreed} aria-describedby="saved-email-agreed-hint" />
                      <span>{t('platform_emails.saved.agreed')}</span>
                    </label>
                    <p id="saved-email-agreed-hint" className="text-muted-foreground">{t('platform_emails.saved.agreed_hint', { count: count('new') })}</p>
                  </div>
                )}
                {going.length > 0 && (
                  <details>
                    <summary className="cursor-pointer underline underline-offset-2">{t('platform_emails.saved.see_list')}</summary>
                    <ScrollBox label={t('platform_emails.saved.see_list')} className="mt-2 max-h-40 overflow-auto">
                      <ul>
                        {going.map((p) => (
                          <li key={p.address}><bdi>{p.name ? `${p.name}, ${p.address}` : p.address}</bdi></li>
                        ))}
                      </ul>
                    </ScrollBox>
                  </details>
                )}
                <p className="text-muted-foreground">{t('platform_emails.saved.limit', { count: check.data.a_day })}</p>
              </div>
            )}
            <p className="text-sm">
              {t('platform_emails.subject')} <bdi className="font-semibold">{ad.subject}</bdi>
            </p>
            <iframe title={saved.name} sandbox="" srcDoc={ad.html} className="h-[40vh] w-full rounded border bg-white" />
            <OwnerTestButton key={email.lang} send={() => sendSavedEmailTest(saved.id, email.lang)} />
            {send.isError && <p role="alert" className="text-sm text-destructive">{t('platform_emails.saved.send_failed')}</p>}
            {check.data && (
              <Button
                type="button"
                isLoading={send.isPending}
                disabled={send.isPending || going.length === 0}
                onClick={() => {
                  if (pressed.current) return;
                  pressed.current = true;
                  send.mutate();
                }}
              >
                {t('platform_emails.saved.send_to', { count: going.length })}
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
