import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NotSavedYet } from '@/components/ui/saved-undo';
import { useQuery } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import {
  TAKBULL_SIGN_IN_URL,
  defaultReceiptSettings,
  receiptMessageForPage,
  receiptTextsToAskAbout,
  startingReceiptSettings,
  type ReceiptTextField,
  type TakbullReceiptSettings,
} from '@shared/takbullReceiptSettings';
import { LIVE_LANGUAGES, parseLanguage } from '@shared/i18n/languages';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { KeptTyping } from '@/components/shared/KeptTyping';
import queryClient from '@/lib/query-client';
import { queryKeys } from '@/lib/queryKeys';
import { loadTakbullReceiptSettings, saveTakbullReceiptSettings } from '@/services/takbullReceipts';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { EmailSlip, ReceiptSlip } from './ReceiptSlips';

/**
 * "Your receipts" (owner, 24 Dec 2026), under Settings > Payments for a studio whose keys are
 * saved on Takbull. Everything is prefilled from the studio (name, language, email); the note and
 * the email texts are saved to the studio's own Takbull account, only when it presses Save, and a
 * text the studio already set in Takbull is kept until it chooses ours. The logo, the details at
 * the top and the design can only be changed inside Takbull, so those get the steps.
 * Rules: packages/shared/src/takbullReceiptSettings.ts.
 */
export function TakbullReceiptSettings() {
  const released = useIsReleased()('takbull_receipts');
  if (!released) return null;
  return <ReceiptSettingsSection />;
}

function ReceiptSettingsSection() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const k = (key: string) => t(`settings.takbull.receipts.${key}`);
  const rtl = i18n.dir() === 'rtl';

  const loaded = useQuery({
    queryKey: queryKeys.takbullReceiptSettings(tenant?.id),
    enabled: !!tenant?.id,
    retry: false,
    queryFn: loadTakbullReceiptSettings,
  });

  const language = parseLanguage(loaded.data?.studio.language) ?? parseLanguage(i18n.language) ?? LIVE_LANGUAGES[0];
  const ours = useMemo(
    () =>
      loaded.data
        ? defaultReceiptSettings({ studioName: loaded.data.studio.name, language, studioEmail: loaded.data.studio.email })
        : null,
    [loaded.data, language],
  );
  const asked = useMemo(
    () => (loaded.data && ours ? receiptTextsToAskAbout(loaded.data.current, ours) : []),
    [loaded.data, ours],
  );

  const [form, setForm] = useState<TakbullReceiptSettings | null>(null);
  const [chosen, setChosen] = useState(false);
  /** The copy tick as saved at Takbull, so the page can say when a change isn't saved yet. */
  const [savedCopy, setSavedCopy] = useState<boolean | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  useEffect(() => {
    if (loaded.data && ours && !form) {
      const start = startingReceiptSettings(loaded.data.current, ours);
      setForm({ ...start, message: receiptMessageForPage(start.message, language) });
      setSavedCopy(start.copyToStudio);
    }
  }, [loaded.data, ours, form, language]);

  const kept = useKeptTyping({ key: 'takbull-receipts', values: form, restore: setForm, ready: form !== null });

  const save = useMutation({
    mutationFn: saveTakbullReceiptSettings,
    onSuccess: async (_data, sent) => {
      kept.done();
      setMessage({ kind: 'ok', text: k('saved') });
      setSavedCopy(sent.copyToStudio);
      await queryClient.invalidateQueries({ queryKey: queryKeys.takbullReceiptSettings() });
    },
    onError: (err: Error) => {
      const reason = { too_long: 'too_long', copy_email: 'copy_email_bad' }[err.message] ?? 'save_failed';
      setMessage({ kind: 'error', text: k(reason) });
    },
  });

  const set = (field: keyof TakbullReceiptSettings, value: string | boolean) =>
    setForm((f) => (f ? { ...f, [field]: value } : f));

  /** "Use the new text": our prefilled wording replaces the studio's own, still only on Save. */
  const useOurs = () => {
    if (!ours) return;
    setForm((f) => {
      if (!f) return f;
      const next = { ...f };
      for (const field of asked) {
        next[field] = field === 'message' ? receiptMessageForPage(ours.message, language) : ours[field];
      }
      return next;
    });
    setChosen(true);
  };

  const logoUrl = loaded.data?.studio.logoUrl ?? null;
  const showAsk = asked.length > 0 && !chosen;
  const askFor = (field: ReceiptTextField) => showAsk && asked.includes(field);

  return (
    <section className="space-y-4 max-w-lg" aria-labelledby="takbull-receipts-title">
      <KeptTyping kept={kept} />
      <div>
        <h2 id="takbull-receipts-title" className="text-lg font-semibold text-foreground">{k('title')}</h2>
        <p className="text-sm text-muted-foreground">{k('hint')}</p>
      </div>

      <Card title={k('about_title')}>
        <p className="text-sm text-muted-foreground">{k('about')}</p>
        <h4 className="text-sm font-semibold mt-3">{k('signin_title')}</h4>
        <ol className="list-decimal ps-5 text-sm space-y-1 mt-1">
          <li>{k('signin_1')}</li>
          <li>{k('signin_2')}</li>
          <li>{k('signin_3')}</li>
        </ol>
        <OpenTakbull label={k('open_takbull')} />
      </Card>

      <Card title={`1. ${k('logo_title')}`}>
        <p className="text-sm text-muted-foreground">{k('logo_hint')}</p>
        <ol className="list-decimal ps-5 text-sm space-y-1 mt-2">
          <li>{k('logo_1')}</li>
          <li>{k('logo_2')}</li>
          <li>{k('logo_3')}</li>
        </ol>
        <div className="flex flex-wrap gap-2 mt-3">
          {logoUrl ? (
            <a
              href={logoUrl}
              download
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center rounded-full px-4 py-2 text-sm font-semibold bg-primary text-on-primary"
            >
              {k('logo_download')}
            </a>
          ) : (
            <p className="text-sm text-muted-foreground">{k('logo_none')}</p>
          )}
          <OpenTakbull label={k('open_takbull')} inline />
        </div>
      </Card>

      {loaded.isLoading && <p className="text-sm text-muted-foreground" role="status">{k('loading')}</p>}
      {loaded.isError && (
        <div className="text-sm space-y-2" role="status">
          <p>{k('load_failed')}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => loaded.refetch()}>{k('retry')}</Button>
        </div>
      )}

      {form && (
        <>
          <Card title={`2. ${k('note_title')}`}>
            <p className="text-sm text-muted-foreground">{k('note_hint')}</p>
            <textarea
              aria-label={k('note_title')}
              className={fieldClass(askFor('note'))}
              rows={3}
              value={form.note}
              onChange={(e) => set('note', e.target.value)}
            />
          </Card>

          <Card title={`3. ${k('email_title')}`}>
            <FieldWithThumb label={k('sender')} thumb={<EmailSlip part="from" rtl={rtl} label={k('thumb_from')} />}>
              <input className={fieldClass(askFor('senderName'))} value={form.senderName} onChange={(e) => set('senderName', e.target.value)} />
            </FieldWithThumb>
            <FieldWithThumb label={k('subject')} thumb={<EmailSlip part="subject" rtl={rtl} label={k('thumb_subject')} />}>
              <input className={fieldClass(askFor('subject'))} value={form.subject} onChange={(e) => set('subject', e.target.value)} />
            </FieldWithThumb>
            <FieldWithThumb label={k('message')} thumb={<EmailSlip part="body" rtl={rtl} label={k('thumb_message')} />}>
              <textarea className={fieldClass(askFor('message'))} rows={6} value={form.message} onChange={(e) => set('message', e.target.value)} />
            </FieldWithThumb>
            <p className="text-xs text-muted-foreground">{k('message_hint')}</p>

            {showAsk && (
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--tint-primary-05)] p-3 mt-3" role="status">
                <p className="text-sm font-semibold">{k('ask_title')}</p>
                <p className="text-sm mb-2">{k('ask_body')}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setChosen(true)}>{k('keep_mine')}</Button>
                  <Button type="button" variant="primary" size="sm" onClick={useOurs}>{k('use_new')}</Button>
                </div>
              </div>
            )}

            {loaded.data?.keepsCopies && (
              <p className="text-sm text-muted-foreground mt-3">{k('keeps_copies')}</p>
            )}
            <label className="flex items-center gap-2 text-sm mt-3">
              <input type="checkbox" checked={form.copyToStudio} onChange={(e) => set('copyToStudio', e.target.checked)} />
              {k('copy')}
            </label>
            {/* Kept behind Save on purpose (Save changes it at Takbull), so say plainly it isn't saved yet. */}
            <NotSavedYet show={savedCopy !== null && form.copyToStudio !== savedCopy} />
            {form.copyToStudio && (
              <label className="block text-sm font-medium mt-2">
                {k('copy_email')}
                <input
                  type="email"
                  dir="ltr"
                  className={fieldClass(false)}
                  value={form.copyEmail}
                  onChange={(e) => set('copyEmail', e.target.value)}
                />
              </label>
            )}
          </Card>
        </>
      )}

      <Card title={`4. ${k('top_title')}`}>
        <div className="flex items-center gap-3">
          <p className="text-sm text-muted-foreground flex-1 min-w-0">{k('top_hint')}</p>
          <ReceiptSlip part="top" rtl={rtl} label={k('thumb_top')} />
        </div>
      </Card>

      <Card title={`5. ${k('design_title')}`}>
        <p className="text-sm text-muted-foreground">{k('design_hint')}</p>
      </Card>

      {message && (
        <p className={`text-sm ${message.kind === 'error' ? 'text-destructive' : 'text-muted-foreground'}`} role={message.kind === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}
      {form && (
        <Button
          type="button"
          variant="primary"
          fullWidth
          isLoading={save.isPending}
          disabled={save.isPending}
          onClick={() => { setMessage(null); save.mutate(form); }}
        >
          {k('save')}
        </Button>
      )}
    </section>
  );
}

function fieldClass(highlight: boolean): string {
  return `mt-1 w-full border rounded px-3 py-2 text-sm ${highlight ? 'border-[var(--color-primary-ink)]' : 'border-border'}`;
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-[var(--border-hairline)] bg-card p-4">
      <h3 className="text-base font-semibold mb-1">{title}</h3>
      {children}
    </div>
  );
}

function OpenTakbull({ label, inline = false }: { label: string; inline?: boolean }) {
  return (
    <a
      href={TAKBULL_SIGN_IN_URL}
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center rounded-full border border-[var(--border-hairline)] px-4 py-2 text-sm font-semibold ${inline ? '' : 'mt-3'}`}
    >
      {label} ↗
    </a>
  );
}

function FieldWithThumb({ label, thumb, children }: { label: string; thumb: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block text-sm font-medium mt-3">
      {label}
      <span className="flex items-center gap-2">
        <span className="flex-1 min-w-0">{children}</span>
        {thumb}
      </span>
    </label>
  );
}
