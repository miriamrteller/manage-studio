import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { RECEIPT_COMMENT_PARTS, receiptComment, type ReceiptCommentPart } from '@shared/receiptComment';
import { LIVE_LANGUAGES, type Language } from '@shared/i18n/languages';
import { receiptLanguage } from '@shared/receiptLanguage';
import { useLanguagesLoaded } from '@/i18n/useLanguagesLoaded';
import { receiptForManualPaymentPossible } from '@shared/paymentReceipt';
import { useSavedUndo } from '@/components/ui/saved-undo';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { EmailMeEveryReceipt } from './EmailMeEveryReceipt';
import { loadClientsWithOwnChoice, sendReceiptTestEmail, useReceiptSettings, useSaveReceiptSettings, type ReceiptSettings as Settings } from './receiptSettings';

/**
 * Finance › Receipt settings (owner, 29 Dec 2026: "a receipt settings tab in finance, controls when
 * and who to send, and also the default comment that selects the data we have for the shoot").
 * Where every receipt starts: when it is made, who is emailed it, and what its comment says. Each
 * receipt can still be changed before it is made. Every choice saves as it is tapped.
 */
export function ReceiptSettings() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const settings = useReceiptSettings();
  const save = useSaveReceiptSettings();
  const saved = useSavedUndo();
  const whenId = useId();
  const change = useMutation({
    mutationFn: async ({ next }: { next: Partial<Settings>; before: Partial<Settings> }) => save(next),
    onSuccess: (_done, { before }) => saved.show(() => save(before)),
  });
  const s = settings.data;
  const set = (next: Partial<Settings>) => {
    if (!s) return;
    const before = Object.fromEntries(Object.keys(next).map((k) => [k, s[k as keyof Settings]])) as Partial<Settings>;
    change.mutate({ next, before });
  };
  const shown = (key: keyof Settings) => (change.isPending && change.variables?.next[key] !== undefined ? change.variables.next[key] : s?.[key]);
  const parts = (shown('commentParts') as ReceiptCommentPart[] | undefined) ?? [];
  /** Chosen, or the one receipts are made in until then: Hebrew in Israel. That one is listed first. */
  const starts = receiptLanguage({ country: tenant?.country });
  const language = receiptLanguage({ country: tenant?.country, receipt_language: shown('language') as Language | null | undefined });
  const languages = [starts, ...LIVE_LANGUAGES.filter((l) => l !== starts)];
  const possible = receiptForManualPaymentPossible(tenant?.invoicing_provider);

  return (
    <div className="max-w-3xl space-y-6" data-testid="receipt-settings" data-tour="receipt-settings">
      <div className="space-y-1">
        <h1 className="text-3xl font-bold">{t('finance.receipt_settings.title')}</h1>
        <p className="text-gray-600">{t('finance.receipt_settings.intro')}</p>
      </div>
      {!possible && (
        <p className="rounded border bg-gray-50 p-3 text-sm">
          {t('finance.receipt_settings.no_service')}{' '}
          <Link className="text-primary underline" to="/admin/settings?tab=invoicing">
            {t('finance.receipt_settings.service_link')}
          </Link>
        </p>
      )}
      {!s ? (
        <p role="status">{t('common.loading')}</p>
      ) : (
        <>
          <fieldset className="space-y-2 rounded border p-4" disabled={change.isPending}>
            <legend id={whenId} className="px-1 font-semibold">
              {t('finance.receipt_settings.when')}
            </legend>
            {([false, true] as const).map((now) => (
              <div key={String(now)} className="text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={`${whenId}-when`}
                    aria-describedby={`${whenId}-${String(now)}`}
                    checked={shown('makeNow') === now}
                    onChange={() => set({ makeNow: now })}
                  />
                  {t(now ? 'finance.receipt_later.now' : 'finance.receipt_later.later')}
                </label>
                <p id={`${whenId}-${String(now)}`} className="ms-6 text-gray-600">
                  {t(now ? 'finance.receipt_settings.now_hint' : 'finance.receipt_settings.later_hint')}
                </p>
              </div>
            ))}
            <p className="text-xs text-gray-600">{t('finance.receipt_settings.when_each')}</p>
          </fieldset>

          <fieldset className="space-y-3 rounded border p-4" disabled={change.isPending}>
            <legend className="px-1 font-semibold">{t('finance.receipt_settings.who')}</legend>
            <div className="text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  aria-describedby={`${whenId}-client`}
                  checked={shown('emailClient') === true}
                  onChange={(e) => set({ emailClient: e.target.checked })}
                />
                {t('finance.receipt_settings.email_client')}
              </label>
              <p id={`${whenId}-client`} className="ms-6 text-gray-600">
                {t('finance.receipt_settings.email_client_hint')} {t('finance.receipt_settings.make_never_sends')}
              </p>
            </div>
            <OwnChoices />
            <EmailMeEveryReceipt />
            <TestEmail />
          </fieldset>

          <fieldset className="space-y-2 rounded border p-4" disabled={change.isPending} data-testid="receipt-language" data-tour="receipt-language">
            <legend className="px-1 font-semibold">{t('finance.receipt_settings.language')}</legend>
            {languages.map((l) => (
              <label key={l} className="flex items-center gap-2 text-sm">
                <input type="radio" name={`${whenId}-language`} checked={language === l} onChange={() => set({ language: l })} />
                {t(`settings.hub.language_${l}`)}
              </label>
            ))}
            <p className="text-sm text-gray-600">{t('finance.receipt_settings.language_hint')}</p>
            <p className="text-xs text-gray-600">{t('finance.receipt_settings.language_each')}</p>
          </fieldset>

          <CommentParts parts={parts} language={language} busy={change.isPending} onChange={(next) => set({ commentParts: next })} />

          {saved.node}
          {change.isError && (
            <p className="text-sm text-destructive" role="alert">
              {t('common.saveFailed')}
            </p>
          )}
          <p className="text-sm text-gray-600">
            {t('finance.receipt_settings.more')}{' '}
            <Link className="text-primary underline" to="/admin/settings?tab=invoicing">
              {t('finance.receipt_settings.service_link')}
            </Link>
          </p>
        </>
      )}
    </div>
  );
}

/**
 * "Test email with an old receipt" (owner, 29 Dec 2026: "it should clearly say what it is doing").
 * The same button as the automatic emails' "Send a test to me". Only to you; nothing is made or sent
 * to a client, and the old receipt stays as it is.
 */
function TestEmail() {
  const { t } = useTranslation();
  const hintId = useId();
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const test = useMutation({
    mutationFn: sendReceiptTestEmail,
    onMutate: () => setStatus(null),
    onSuccess: (result) =>
      setStatus(
        result.ok
          ? { tone: 'ok', text: t(result.oldReceipt ? 'finance.receipt_settings.test_sent_old' : 'finance.receipt_settings.test_sent_sample', { email: result.to, number: result.oldReceipt ?? '' }) }
          : { tone: 'error', text: t(result.reason === 'daily_limit' ? 'auto_emails.test_limit' : 'auto_emails.test_failed') },
      ),
  });
  return (
    <div className="space-y-1 border-t pt-3 text-sm" data-testid="receipt-test-email">
      <Button type="button" variant="secondary" aria-describedby={hintId} onClick={() => test.mutate()} isLoading={test.isPending}>
        {t('finance.receipt_settings.test_button')}
      </Button>
      <p id={hintId} className="text-gray-600">
        {t('finance.receipt_settings.test_hint')}
      </p>
      {status && (
        <p role={status.tone === 'error' ? 'alert' : 'status'} className={status.tone === 'error' ? 'text-destructive' : ''}>
          {status.text}
        </p>
      )}
    </div>
  );
}

/** "What the comment says": the details it starts with, and how a receipt would read. */
function CommentParts({ parts, language, busy, onChange }: { parts: ReceiptCommentPart[]; language: Language; busy: boolean; onChange: (parts: ReceiptCommentPart[]) => void }) {
  const { t } = useTranslation();
  // In the language receipts are made in, with made-up details. Often another language than the screen's: its words load on their own.
  const wordsLoaded = useLanguagesLoaded([language]);
  const made = (key: string) => t(`finance.receipt_settings.example_details.${key}`, { lng: language });
  const example = receiptComment(
    { title: made('title'), label: made('label'), location: made('location'), quoteNotes: made('quote_notes'), shootDate: '2026-07-12', paidOn: '2026-07-03' },
    parts,
    language,
  );
  return (
    <fieldset className="space-y-2 rounded border p-4" disabled={busy}>
      <legend className="px-1 font-semibold">{t('finance.receipt_settings.comment')}</legend>
      <p className="text-sm text-gray-600">{t('finance.receipt_settings.comment_hint')}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {RECEIPT_COMMENT_PARTS.map((part) => (
          <label key={part} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={parts.includes(part)}
              onChange={(e) => onChange(e.target.checked ? [...parts, part] : parts.filter((p) => p !== part))}
            />
            {t(`finance.receipt_settings.parts.${part}`)}
          </label>
        ))}
      </div>
      <p className="text-sm" data-testid="receipt-comment-example">
        <span className="text-gray-600">{t('finance.receipt_settings.example')}</span>{' '}
        {wordsLoaded && <bdi>{example || t('finance.receipt_settings.example_blank')}</bdi>}
      </p>
      <p className="text-xs text-gray-600">{t('finance.receipt_settings.comment_never')}</p>
    </fieldset>
  );
}

/** Clients with their own choice, each a link to where it is changed. */
function OwnChoices() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: queryKeys.receiptClientChoices(tenant?.id),
    enabled: !!tenant?.id,
    queryFn: () => loadClientsWithOwnChoice(tenant!.id),
  });
  const list = query.data ?? [];
  if (list.length === 0) return <p className="text-xs text-gray-600">{t('finance.receipt_settings.own_none')}</p>;
  return (
    <div className="text-sm">
      <button type="button" className="text-primary underline" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {t('finance.receipt_settings.own', { count: list.length })}
      </button>
      {open && (
        <ul className="mt-1 space-y-1 ps-4">
          {list.map((p) => (
            <li key={p.id}>
              <Link className="text-primary underline" to={`/admin/people/${p.id}`} dir="auto">
                {p.name ?? t('finance.import.receipts.no_name')}
              </Link>{' '}
              <span className="text-gray-600">
                {t(p.receipt_email_client ? 'finance.receipt_settings.own_always' : 'finance.receipt_settings.own_never')}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
