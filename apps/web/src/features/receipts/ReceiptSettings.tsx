import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery } from '@tanstack/react-query';
import { RECEIPT_COMMENT_PARTS, receiptComment, type ReceiptCommentPart } from '@shared/receiptComment';
import { languageOf } from '@shared/i18n/languages';
import { receiptForManualPaymentPossible } from '@shared/paymentReceipt';
import { useSavedUndo } from '@/components/ui/saved-undo';
import { useTenant } from '@/hooks/useTenant';
import { supabase } from '@/lib/supabase';
import { queryKeys } from '@/lib/queryKeys';
import { EmailMeEveryReceipt } from './EmailMeEveryReceipt';
import { useReceiptSettings, useSaveReceiptSettings, type ReceiptSettings as Settings } from './receiptSettings';

/** Made-up details for the example under the comment's ticks. */
const EXAMPLE = {
  en: { title: 'Family Session', label: 'Deposit', location: 'Tel Aviv', quoteNotes: 'Includes 30 edited photos' },
  he: { title: 'צילומי משפחה', label: 'מקדמה', location: 'תל אביב', quoteNotes: 'כולל 30 תמונות ערוכות' },
} as const;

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
              <label key={String(now)} className="flex items-start gap-2 text-sm">
                <input
                  type="radio"
                  className="mt-1"
                  name={`${whenId}-when`}
                  checked={shown('makeNow') === now}
                  onChange={() => set({ makeNow: now })}
                />
                <span>
                  <span className="block">{t(now ? 'finance.receipt_later.now' : 'finance.receipt_later.later')}</span>
                  <span className="block text-gray-600">{t(now ? 'finance.receipt_settings.now_hint' : 'finance.receipt_settings.later_hint')}</span>
                </span>
              </label>
            ))}
            <p className="text-xs text-gray-600">{t('finance.receipt_settings.when_each')}</p>
          </fieldset>

          <fieldset className="space-y-3 rounded border p-4" disabled={change.isPending}>
            <legend className="px-1 font-semibold">{t('finance.receipt_settings.who')}</legend>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={shown('emailClient') === true} onChange={(e) => set({ emailClient: e.target.checked })} />
              <span>
                <span className="block">{t('finance.receipt_settings.email_client')}</span>
                <span className="block text-gray-600">{t('finance.receipt_settings.email_client_hint')}</span>
              </span>
            </label>
            <OwnChoices />
            <EmailMeEveryReceipt />
          </fieldset>

          <CommentParts parts={parts} busy={change.isPending} onChange={(next) => set({ commentParts: next })} />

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

/** "What the comment says": the details it starts with, and how a receipt would read. */
function CommentParts({ parts, busy, onChange }: { parts: ReceiptCommentPart[]; busy: boolean; onChange: (parts: ReceiptCommentPart[]) => void }) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const language = languageOf(tenant?.language_default, 'he');
  const example = receiptComment(
    { ...EXAMPLE[language === 'he' ? 'he' : 'en'], shootDate: '2026-07-12', paidOn: '2026-07-03' },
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
        <bdi>{example || t('finance.receipt_settings.example_blank')}</bdi>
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
    queryFn: async () => {
      const { data, error } = await supabase
        .from('people')
        .select('id, name, receipt_email_client')
        .eq('tenant_id', tenant!.id)
        .not('receipt_email_client', 'is', null)
        .order('name')
        .limit(200);
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; name: string | null; receipt_email_client: boolean }>;
    },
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
