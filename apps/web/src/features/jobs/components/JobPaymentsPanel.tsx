import { ClientMoneyButtons } from '@/features/client-actions/ClientMoneyButtons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useJobPaymentRequests } from '../hooks/useJobPaymentRequests';
import { JOB_CONTACT_SELECT, jobContactFromRow, type JobContact, type JobContactRow } from '../lib/jobContact';
import { defaultRequestTotalMinor } from '../lib/jobPaymentFormat';
import type { JobPaymentRequest } from '../services/jobPaymentService';
import { JobPaymentRequestForm } from './JobPaymentRequestForm';
import { JobPaymentRequestRow } from './JobPaymentRequestRow';
import { ManualPaymentDialog, type ManualAction } from './ManualPaymentDialog';
import type { RecordedReceiptEmails } from '@/features/receipts/receiptEmails';
import { friendlyError } from '@/lib/userError';
import { formatCurrency } from '@shared/format';
import { EditEmailSection } from '@/features/email-texts/EditEmailSection';
import { useReleasedEditableEmail } from '@/features/email-texts/useEditableEmail';
import { isCollectable, outstandingMinor, paidMinor } from '@shared/jobPaymentRequestState';
import { studioDate } from '@shared/studioTime';
import { currencyOf } from '@shared/currency';

import { queryKeys } from '@/lib/queryKeys';
interface Props {
  engagementId: string;
  /** The shoot's package price (minor units): a new request starts from what is left of it. */
  packagePriceMinor?: number | null;
  /** Who to ask for the payment. */
  client?: { id: string; name: string } | null;
}

/**
 * Slot component rendered by Thread A's job (shoot) page.
 * Deposit/balance requests, pay links (email + WhatsApp), manual cash/bank
 * payments, manual refunds, invoice links, and the gallery gate.
 */
export function JobPaymentsPanel({ engagementId, packagePriceMinor, client }: Props) {
  const { t, i18n } = useTranslation();
  // The studio's own words in the payment link email (owner, 17 Dec 2026).
  const words = useReleasedEditableEmail('payment_link');
  const tenant = useTenant();
  const language = i18n.language;
  const currency = currencyOf(tenant?.currency);
  const { requests, isLoading, error, create, setStatus, sendLink, recordManualPayment, recordManualRefund } =
    useJobPaymentRequests(engagementId);
  const [showForm, setShowForm] = useState(false);
  const [manual, setManual] = useState<ManualAction | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const contactQuery = useQuery({
    queryKey: queryKeys.jobContact(engagementId),
    queryFn: async (): Promise<JobContact> => {
      const { data } = await supabase
        .from('engagements')
        .select(JOB_CONTACT_SELECT)
        .eq('id', engagementId)
        .maybeSingle();
      return jobContactFromRow(data as JobContactRow | null);
    },
  });

  const busy = sendLink.isPending || setStatus.isPending || recordManualPayment.isPending || recordManualRefund.isPending;
  const outstanding = outstandingMinor(requests);
  const paid = paidMinor(requests);

  // "Record a payment" (owner, 13 Nov 2026: fewest steps): the next open request,
  // or, with nothing open, a new one for what is left of the package.
  const openRequest = requests.find((r) => isCollectable(r.status)) ?? null;
  const startRecordPayment = () =>
    setManual(
      openRequest
        ? { kind: 'mark_paid', request: openRequest }
        : { kind: 'record_new', amountMinor: defaultRequestTotalMinor(packagePriceMinor, requests), currency },
    );
  const recordNewPayment = async (
    amountMinor: number,
    method: Parameters<typeof recordManualPayment.mutateAsync>[0]['method'],
    note?: string,
    sendConfirmation?: boolean,
    reference?: string,
    emails?: RecordedReceiptEmails,
  ) => {
    const [made] = await create.mutateAsync([
      { label: t('pages.jobs.payments.form.defaultLabel'), amount_minor: amountMinor, due_date: null, max_installments: 1 },
    ]);
    if (!made) throw new Error(t('errors.generic'));
    await recordManualPayment.mutateAsync({ id: made.id, method, note, sendConfirmation, reference, emails });
  };

  const handleSend = async (r: JobPaymentRequest) => {
    setNotice(null);
    try {
      if (!(await words.save())) return;
      const res = await sendLink.mutateAsync(r.id);
      setNotice(t('pages.jobs.payments.linkSentTo', { email: res.recipientEmail }));
    } catch (err) {
      setNotice(friendlyError(err, t));
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('pages.jobs.payments.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {t('pages.jobs.payments.summary', {
            paid: formatCurrency(paid, currency, language),
            outstanding: formatCurrency(outstanding, currency, language),
          })}
        </p>
        {isLoading && <p className="text-sm">{t('common.loading')}</p>}
        {error && <p role="alert" className="text-sm text-error">{friendlyError(error, t)}</p>}
        {!isLoading && requests.length === 0 && !showForm && (
          <p className="text-sm text-muted-foreground">{t('pages.jobs.payments.empty')}</p>
        )}
        <ul className="divide-y">
          {requests.map((r) => (
            <JobPaymentRequestRow
              key={r.id}
              request={r}
              language={language}
              clientPhone={contactQuery.data?.phone ?? null}
              studioName={tenant?.name ?? ''}
              busy={busy}
              onSendLink={() => void handleSend(r)}
              onMarkPaid={() => setManual({ kind: 'mark_paid', request: r })}
              onRefund={() => setManual({ kind: 'refund', request: r })}
              onCancel={() => setStatus.mutate({ id: r.id, status: 'cancelled' })}
              onReopen={() => setStatus.mutate({ id: r.id, status: 'pending' })}
            />
          ))}
        </ul>
        {requests.some((r) => isCollectable(r.status)) && (
          <EditEmailSection ed={words} disabled={busy} hint={t('email_texts.hint_payment_link')} />
        )}
        {notice && <p aria-live="polite" className="text-sm">{notice}</p>}
        {showForm ? (
          <JobPaymentRequestForm
            engagementId={engagementId}
            currency={currency}
            jobDate={contactQuery.data?.bookedStartsAt ? studioDate(new Date(contactQuery.data.bookedStartsAt)) : null}
            defaultTotalMinor={defaultRequestTotalMinor(packagePriceMinor, requests)}
            isSubmitting={create.isPending}
            onCancel={() => setShowForm(false)}
            onSubmit={async (reqs) => {
              await create.mutateAsync(reqs);
              setShowForm(false);
            }}
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            {client && <ClientMoneyButtons person={client} engagementId={engagementId} record={false} />}
            {/* Each open request has its own "Record a payment" (audit C6); this one is for money with no request. */}
            {!openRequest && (
              <Button size="sm" variant="primary" disabled={busy} onClick={startRecordPayment}>
                {t('finance.record_payment.title')}
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => setShowForm(true)}>
              {t('pages.jobs.payments.add')}
            </Button>
          </div>
        )}
      </CardContent>
      <ManualPaymentDialog
        action={manual}
        engagementId={engagementId}
        language={language}
        isSubmitting={create.isPending || recordManualPayment.isPending || recordManualRefund.isPending}
        onClose={() => setManual(null)}
        onMarkPaid={(id, method, note, sendConfirmation, amountMinor, reference, emails) =>
          recordManualPayment.mutateAsync({ id, method, note, sendConfirmation, amountMinor, reference, emails })
        }
        onRefund={(paymentId, reason, amountMinor, requestKey) => recordManualRefund.mutateAsync({ paymentId, reason, amountMinor, requestKey })}
        onRecordNew={recordNewPayment}
      />
    </Card>
  );
}

export default JobPaymentsPanel;
