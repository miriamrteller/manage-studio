import { useId, useMemo, useState } from 'react';
import { matchesSearch } from '@shared/nameSearch';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { formatCurrency, localeFor } from '@shared/format';
import { guessClientFromText, paymentsAddress } from '@shared/emailReplies';
import type { OwedItem } from '@shared/owed';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { useTenant } from '@/hooks/useTenant';
import { inboundEmailDomain } from '@/lib/inboundEmail';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { RecordAnyPaymentForm } from '@/features/finance/components/RecordAnyPaymentForm';
import { invalidateAfterOfflinePayment } from '@/features/students/lib/offlinePaymentCaches';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { OWED_QUERY_KEY, useOwed } from '@/features/finance-admin/hooks/useOwed';
import { PayDirectService, type ScreenshotToMatch } from './payDirectService';

/**
 * Finance › Payments: screenshots the studio forwarded to its own payments address (a picture
 * that came on WhatsApp or in a new email), owner 24 Dec 2026. A forwarded picture doesn't say
 * whose payment it is, so each waits here until the studio picks one of the payments clients
 * owe; when the email names just one owing client, theirs is picked already. "Save and
 * confirm" puts the picture on that payment and opens Record payment, prefilled. Nothing is
 * marked paid until the studio records it.
 */
/** Pure: a forwarded screenshot found by a search, by who sent it, its subject or its words. */
export function screenshotToMatchMatches(row: Pick<ScreenshotToMatch, 'from_email' | 'subject' | 'excerpt'>, search: string): boolean {
  return matchesSearch(search, [row.from_email, row.subject, row.excerpt]);
}

export function ScreenshotsToMatch({ search = '' }: { search?: string }) {
  const { t } = useTranslation();
  const id = useId();
  const tenant = useTenant();
  const released = useIsReleased()('email_reply_screenshots');
  const list = useQuery({
    queryKey: queryKeys.paymentScreenshotsToMatch(),
    queryFn: () => PayDirectService.listToMatch(),
    enabled: released,
  });
  const owed = useOwed({ enabled: released && (list.data?.length ?? 0) > 0 });

  if (!released || !tenant?.subdomain) return null;
  const address = paymentsAddress(tenant.subdomain, inboundEmailDomain());
  const rows = (list.data ?? []).filter((row) => screenshotToMatchMatches(row, search));

  return (
    <section className="space-y-3 rounded-lg border border-border p-4" aria-labelledby={`${id}-title`}>
      <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-950">
        <p id={`${id}-title`} className="font-semibold">{t('pay_direct.to_match.forward_title')}</p>
        <p>
          {t('pay_direct.to_match.forward_body')} <span dir="ltr" className="font-semibold">{address}</span>
        </p>
      </div>
      {rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((row) => (
            <ToMatchRow key={row.id} row={row} items={owed.items} />
          ))}
        </ul>
      )}
    </section>
  );
}

function itemLabel(item: OwedItem, locale: string): string {
  return `${item.personName} · ${formatCurrency(item.amountMinor, item.currency, locale)} ${item.name}`.trim();
}

function ToMatchRow({ row, items }: { row: ScreenshotToMatch; items: OwedItem[] }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const locale = localeFor(i18n.language);
  const selectId = useId();

  // The email names exactly one owing client who owes one thing: that payment is picked.
  const guessed = useMemo(() => {
    const personId = guessClientFromText(`${row.subject ?? ''}\n${row.excerpt ?? ''}`, items);
    const theirs = personId ? items.filter((i) => i.personId === personId) : [];
    return theirs.length === 1 ? theirs[0].key : '';
  }, [row.subject, row.excerpt, items]);
  const [picked, setPicked] = useState<string | null>(null);
  const key = picked ?? guessed;
  const item = items.find((i) => i.key === key) ?? null;
  const [recording, setRecording] = useState<OwedItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.paymentScreenshotsToMatch() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.clientPaymentProofs() });
    void queryClient.invalidateQueries({ queryKey: [OWED_QUERY_KEY] });
  };

  const save = useMutation({
    mutationFn: async (chosen: OwedItem) => {
      await PayDirectService.matchScreenshot(row.id, { requestId: chosen.requestId, engagementId: chosen.engagementId });
      return chosen;
    },
    onSuccess: (chosen) => {
      setError(null);
      setRecording(chosen);
    },
    onError: (err) => setError(friendlyError(err, t)),
  });

  const dismiss = useMutation({
    mutationFn: () => PayDirectService.dismissScreenshot(row),
    onSuccess: refresh,
    onError: (err) => setError(friendlyError(err, t)),
  });

  if (recording) {
    return (
      <li className="space-y-2 rounded-md border p-3 text-sm">
        <RecordAnyPaymentForm
          title={t('owed.record_title', { name: recording.personName })}
          prefill={{
            person: { id: recording.personId, name: recording.personName },
            itemKey: recording.key,
            amountMinor: recording.oldestMinor ?? recording.amountMinor,
          }}
          onRecorded={() => {
            void invalidateAfterOfflinePayment(queryClient, tenant?.id, recording.personId);
            refresh();
          }}
        />
        {(recording.periods?.length ?? 0) > 1 && <p className="text-muted-foreground">{t('pay_direct.to_match.several_months')}</p>}
        <Button size="sm" variant="ghost" onClick={refresh}>
          {t('pay_direct.to_match.later')}
        </Button>
      </li>
    );
  }

  return (
    <li className="flex flex-wrap items-end justify-between gap-3 rounded-md border p-3 text-sm">
      <div className="min-w-0 flex-1 space-y-2">
        <p className="font-medium">{t('pay_direct.to_match.title')}</p>
        <p className="text-muted-foreground">
          {[row.subject, new Date(row.received_at).toLocaleDateString(locale, { day: 'numeric', month: 'short' })]
            .filter(Boolean)
            .join(' · ')}
          {row.image_url && (
            <>
              {' · '}
              <a href={row.image_url} target="_blank" rel="noreferrer" className="font-medium underline">
                {t('pay_direct.studio.open_screenshot')}
              </a>
            </>
          )}
        </p>
        <label htmlFor={selectId} className="block font-medium">
          {t('pay_direct.to_match.whose')}
        </label>
        <Select id={selectId} value={key} onChange={(e) => setPicked(e.target.value)}>
          <option value="">{t('pay_direct.to_match.pick')}</option>
          {items.map((i) => (
            <option key={i.key} value={i.key}>
              {itemLabel(i, locale)}
            </option>
          ))}
        </Select>
        {items.length === 0 && <p className="text-muted-foreground">{t('pay_direct.to_match.nothing_owed')}</p>}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" disabled={!item || save.isPending} isLoading={save.isPending} onClick={() => item && save.mutate(item)}>
          {t('pay_direct.to_match.save_confirm')}
        </Button>
        <Button size="sm" variant="ghost" disabled={dismiss.isPending} onClick={() => dismiss.mutate()}>
          {t('pay_direct.to_match.not_payment')}
        </Button>
      </div>
    </li>
  );
}
