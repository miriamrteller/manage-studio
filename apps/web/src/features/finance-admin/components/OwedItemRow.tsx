import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { formatCurrency, localeFor } from '@shared/format';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { RecordAnyPaymentForm } from '@/features/finance/components/RecordAnyPaymentForm';
import { formatPeriod } from '@/features/finance/components/RecordPaymentModal';
import { invalidateAfterOfflinePayment } from '@/features/students/lib/offlinePaymentCaches';
import { useTenant } from '@/hooks/useTenant';
import { friendlyError } from '@/lib/userError';
import { OWED_QUERY_KEY } from '../hooks/useOwed';
import type { OwedItem } from '@shared/owed';
import { monthNames } from '@shared/monthlyFees';
import { studioDate } from '@shared/studioTime';
import { languageOf } from '@shared/i18n/languages';
import { sendOwedReminder } from '../services/owedService';
import { payLinkFor } from '../lib/payLink';
import { EditEmailSection } from '@/features/email-texts/EditEmailSection';
import { useReleasedEditableEmail } from '@/features/email-texts/useEditableEmail';

/** Kept here too for older imports; the rule lives in ../lib/payLink. */
export { payLinkFor };

/** A date for "since" and "due": 12 Nov, in the admin's language. */
export function owedDate(value: string, language: string): string {
  const day = value.length === 10 ? new Date(`${value}T12:00:00Z`) : new Date(value);
  return day.toLocaleDateString(localeFor(language), { day: 'numeric', month: 'short' });
}

/**
 * One thing a client owes, with what can be done about it right there: record a payment
 * (prefilled with this item and amount), send the client a reminder with their pay link
 * (an automatic OpalSwift email), or copy the pay link.
 */
export function OwedItemRow({ item }: { item: OwedItem }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const [recording, setRecording] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const locale = localeFor(i18n.language);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: [OWED_QUERY_KEY] });
    await invalidateAfterOfflinePayment(queryClient, tenant?.id, item.personId);
  };

  // The studio's own words in the reminder (owner, 17 Dec 2026). One tap still sends it.
  const words = useReleasedEditableEmail(
    item.kind === 'class_place' ? 'enrolment_link' : item.kind === 'request' ? 'payment_link' : null,
  );

  const remind = useMutation({
    mutationFn: async () => {
      if (!(await words.save())) throw new Error(t('email_texts.save_error'));
      return sendOwedReminder(item);
    },
    onSuccess: (to) => setMessage({ ok: true, text: to ? t('owed.reminder_sent_to', { email: to }) : t('owed.reminder_sent') }),
    onError: (err) => setMessage({ ok: false, text: friendlyError(err, t) }),
  });

  const copyLink = async () => {
    if (!item.publicToken) return;
    try {
      await navigator.clipboard.writeText(payLinkFor(item.publicToken));
      setMessage({ ok: true, text: t('owed.link_copied') });
    } catch {
      setMessage({ ok: false, text: t('owed.link_copy_failed') });
    }
  };

  const what =
    item.kind === 'month_open'
      ? t('owed.kind.month_open', { months: monthNames(item.periods ?? [], languageOf(i18n.language), studioDate()) })
      : item.kind === 'month_part'
      ? t('owed.kind.month_part', {
          what: item.period === 'term' || !item.period ? t('finance.record_payment.the_term') : formatPeriod(item.period, i18n.language),
          paid: formatCurrency(item.paidMinor ?? 0, item.currency, locale),
          due: formatCurrency(item.dueMinor ?? 0, item.currency, locale),
        })
      : item.kind === 'class_place'
      ? t('owed.kind.class_place')
      : item.kind === 'monthly_failed'
        ? t('owed.kind.monthly_failed')
        : item.forWhat && item.forWhat !== 'other'
          ? t(`owed.for.${item.forWhat}`)
          : item.context;

  return (
    <li className="space-y-2 py-3" data-testid="owed-item">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 text-sm">
          <p className="font-medium">
            {item.restOf && item.name ? t('pages.jobs.payments.rest_of', { label: item.name }) : item.name || what}
          </p>
          <p className="text-muted-foreground">
            {[item.name ? what : null, item.dueDate ? t('owed.due', { date: owedDate(item.dueDate, i18n.language) }) : item.since ? t('owed.since', { date: owedDate(item.since, i18n.language) }) : null]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {item.kind === 'month_open' && (item.remindedOn || item.remindOn) && (
            <p className="text-muted-foreground">
              {[
                item.remindedOn ? t('owed.reminded_on', { date: owedDate(item.remindedOn, i18n.language) }) : null,
                item.remindOn ? t('owed.remind_on', { date: owedDate(item.remindOn, i18n.language) }) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          {(item.periods?.length ?? 0) > 1 && <p className="text-muted-foreground">{t('owed.oldest_first')}</p>}
          {item.proofSent && (
            <p className="mt-1">
              <Badge variant="default">{t('owed.proof_sent')}</Badge>{' '}
              <Link to="/admin/finance/payments" className="text-primary underline underline-offset-2">
                {t('owed.proof_open')}
              </Link>
            </p>
          )}
        </div>
        <p className="shrink-0 font-semibold">{formatCurrency(item.amountMinor, item.currency, locale)}</p>
      </div>

      {!recording && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="primary" onClick={() => setRecording(true)}>
            {t('owed.record')}
          </Button>
          {item.kind !== 'monthly_failed' && item.kind !== 'month_part' && item.kind !== 'month_open' && (
            <Button size="sm" variant="outline" isLoading={remind.isPending} disabled={remind.isPending} onClick={() => remind.mutate()}>
              {t('owed.remind')}
            </Button>
          )}
          {item.publicToken && (
            <Button size="sm" variant="outline" onClick={() => void copyLink()}>
              {t('owed.copy_link')}
            </Button>
          )}
        </div>
      )}

      {!recording && item.kind !== 'monthly_failed' && item.kind !== 'month_open' && (
        <EditEmailSection ed={words} disabled={remind.isPending} hint={t(item.kind === 'request' ? 'email_texts.hint_payment_link' : 'email_texts.hint_enrolment_link')} />
      )}

      {recording && (
        <>
          <RecordAnyPaymentForm
            title={t('owed.record_title', { name: item.personName })}
            prefill={{
              person: { id: item.personId, name: item.personName },
              itemKey: item.key,
              // Several months open: a payment pays the oldest one first.
              amountMinor: item.oldestMinor ?? item.amountMinor,
            }}
            onRecorded={() => {
              setRecording(false);
              void refresh();
            }}
          />
          <Button size="sm" variant="ghost" onClick={() => setRecording(false)}>
            {t('common.cancel')}
          </Button>
        </>
      )}

      {message && (
        <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-muted-foreground' : 'text-destructive'}`}>
          {message.text}
        </p>
      )}
    </li>
  );
}
