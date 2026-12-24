import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { receiptBox, type ReceiptBox } from '@shared/paymentReceipt';
import { formatDate, localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { quoteWhatsAppUrl } from '@/features/quotes/lib/quoteLinks';
import {
  PaymentReceiptService,
  RECEIPT_BOX_RELEASE,
  ReceiptActionError,
  receiptLinkUrl,
  type ReceiptPayment,
} from './paymentReceiptService';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** True when this studio has the receipt box (release list: receipt_send_later). */
export function useReceiptBoxOn(): boolean {
  return useIsReleased()(RECEIPT_BOX_RELEASE);
}

/**
 * The receipt box on a payment (owner, 24 Dec 2026): Create receipt (a clear press, never a side
 * effect), then Send receipt by email or WhatsApp, as often as needed. A payment never gets a
 * second receipt. Same box on the client page, Finance > Payments, projects and Finance > Import.
 */
export function PaymentReceiptBox({ paymentId, onChanged }: { paymentId: string; onChanged?: () => void }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const on = useReceiptBoxOn();
  const [email, setEmail] = useState('');
  const [sendOpen, setSendOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const query = useQuery({
    queryKey: queryKeys.paymentReceipt(tenant?.id, paymentId),
    queryFn: () => PaymentReceiptService.load(tenant!.id, paymentId),
    enabled: on && !!tenant?.id,
    // While the invoicing service is making it, look again every few seconds.
    refetchInterval: (q) => {
      const p = q.state.data as ReceiptPayment | null | undefined;
      return p && boxOf(p, tenant?.invoicing_provider).state === 'making' ? 4000 : false;
    },
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.paymentReceipt(tenant?.id, paymentId) });
    onChanged?.();
  };

  const action = useMutation({
    mutationFn: async (
      a: { kind: 'create' } | { kind: 'email' } | { kind: 'whatsapp'; win: Window | null } | { kind: 'resolve'; found: boolean },
    ) => {
      const typed = email.trim().toLowerCase() || undefined;
      if (a.kind === 'create') return { a, r: await PaymentReceiptService.create(paymentId, typed) };
      if (a.kind === 'email') return { a, r: await PaymentReceiptService.sendEmail(paymentId, typed) };
      if (a.kind === 'resolve') return { a, r: await PaymentReceiptService.resolveUnsure(paymentId, a.found) };
      try {
        return { a, r: await PaymentReceiptService.whatsapp(paymentId) };
      } catch (err) {
        a.win?.close();
        throw err;
      }
    },
    onSuccess: async ({ a, r }) => {
      setNotice(null);
      if (a.kind === 'email') setNotice(t('finance.receipt_box.sent_to', { email: r.sent_to ?? '' }));
      if (a.kind === 'whatsapp' && r.token) {
        const p = query.data;
        const number = p?.external_document_number ?? '';
        const message = t('finance.receipt_box.whatsapp_message', {
          studio: tenant?.name ?? '',
          number,
          url: receiptLinkUrl(r.token),
        });
        const url = quoteWhatsAppUrl(r.phone ?? null, message);
        if (a.win) a.win.location.href = url;
        else window.open(url, '_blank', 'noopener');
      }
      setSendOpen(false);
      setEmail('');
      await refresh();
    },
    onError: async () => {
      await refresh();
    },
  });

  if (!on || !query.data) return null;
  const payment = query.data;
  const box = boxOf(payment, tenant?.invoicing_provider);
  if (box.state === 'hidden') return null;

  const busy = action.isPending;
  const emailOk = EMAIL_RE.test(email.trim());
  const hasEmail = !!payment.person?.email?.trim();
  const provider = t([`settings.provider_names.${tenant?.invoicing_provider}`], {
    defaultValue: tenant?.invoicing_provider ?? '',
  });
  const error =
    action.error instanceof ReceiptActionError
      ? t(`finance.receipt_box.refusal.${action.error.reason}`)
      : action.error
        ? t('finance.receipt_box.refusal.failed')
        : null;
  const when = (iso: string) => formatDate(iso, localeFor(i18n.language), { timeZone: STUDIO_TIME_ZONE });

  const emailInput = (label: string) => (
    <label className="block min-w-[14rem] flex-1">
      <span className="sr-only">{label}</span>
      <input
        type="email"
        className="form-input w-full"
        dir="ltr"
        placeholder={label}
        value={email}
        disabled={busy}
        onChange={(e) => setEmail(e.target.value)}
      />
    </label>
  );

  return (
    <div className="mt-1 space-y-1 text-sm" data-testid="receipt-box" data-state={box.state}>
      {box.state === 'can_create' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {box.needsEmail && emailInput(t('finance.receipt_box.client_email'))}
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={busy || (box.needsEmail && !emailOk)}
              isLoading={busy}
              onClick={() => action.mutate({ kind: 'create' })}
            >
              {t('finance.receipt_box.create')}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {box.needsEmail
              ? t('finance.receipt_box.needs_email', { provider })
              : t('finance.receipt_box.create_note')}
          </p>
        </>
      )}

      {box.state === 'making' && (
        <Button type="button" variant="outline" size="sm" disabled>
          {t('finance.receipt_box.making')}
        </Button>
      )}

      {box.state === 'unsure' && (
        <>
          <p>{t('finance.receipt_box.unsure', { provider })}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => action.mutate({ kind: 'resolve', found: true })}>
              {t('finance.receipt_box.unsure_found', { provider })}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => action.mutate({ kind: 'resolve', found: false })}>
              {t('finance.receipt_box.unsure_not_found')}
            </Button>
          </div>
        </>
      )}

      {box.state === 'made_in_provider' && (
        <p className="text-muted-foreground">{t('finance.receipt_box.made_in_provider', { provider })}</p>
      )}

      {box.state === 'made' && (
        <>
          <p>
            <span>{t('finance.receipt_box.receipt', { number: box.number ?? '' })}</span>
            {box.sentAt && box.sentVia && (
              <span className="text-muted-foreground">
                {' · '}
                {t(`finance.receipt_box.sent_${box.sentVia}`, { date: when(box.sentAt) })}
              </span>
            )}
            {box.url && (
              <>
                {' · '}
                <a href={box.url} target="_blank" rel="noopener noreferrer" className="text-primary underline">
                  {t('finance.receipt_box.view')}
                </a>
              </>
            )}
          </p>
          {!sendOpen ? (
            <Button
              type="button"
              variant={box.sentAt ? 'outline' : 'primary'}
              size="sm"
              disabled={busy}
              onClick={() => setSendOpen(true)}
            >
              {box.sentAt ? t('finance.receipt_box.send_again') : t('finance.receipt_box.send')}
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {!hasEmail && emailInput(t('finance.receipt_box.client_email'))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || (!hasEmail && !emailOk)}
                isLoading={busy && action.variables?.kind === 'email'}
                onClick={() => action.mutate({ kind: 'email' })}
              >
                {t('finance.receipt_box.by_email')}
              </Button>
              {box.url && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  isLoading={busy && action.variables?.kind === 'whatsapp'}
                  onClick={() => action.mutate({ kind: 'whatsapp', win: window.open('', '_blank') })}
                >
                  {t('finance.receipt_box.by_whatsapp')}
                </Button>
              )}
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setSendOpen(false)}>
                {t('finance.receipt_box.cancel')}
              </Button>
            </div>
          )}
        </>
      )}

      {notice && (
        <p className="text-xs" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function boxOf(payment: ReceiptPayment, invoicingProvider: string | null | undefined): ReceiptBox {
  return receiptBox(payment, { invoicingProvider, clientEmail: payment.person?.email });
}
