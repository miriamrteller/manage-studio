import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { receiptBox, receiptNotSentIsKnown, receiptWord, type ReceiptBox } from '@shared/paymentReceipt';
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
 * The receipt box on a payment (owner, 24 Dec 2026). Making and sending are two separate presses
 * (owner, 29 Dec 2026): Make receipt makes it and sends nothing; once made, Open receipt opens it
 * and Send receipt sends that same one by email or WhatsApp, as often as needed. A payment never
 * gets a second receipt. The words follow what was issued: receipt, invoice, or document.
 * Same box on the client page, Finance > Payments, projects and Finance > Import.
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

  const [openError, setOpenError] = useState(false);
  /** Open receipt: the window opens with the press (so it isn't blocked), then gets the file's address. */
  const openReceipt = async () => {
    setOpenError(false);
    const win = window.open('', '_blank');
    const url = await PaymentReceiptService.fileUrl(paymentId).catch(() => null);
    if (url && win) win.location.href = url;
    else if (url) window.open(url, '_blank', 'noopener');
    else {
      win?.close();
      setOpenError(true);
    }
  };

  /** The box's words for this payment's document: a receipt, an invoice, or a neutral document. */
  const say = (key: string, values?: Record<string, string>) => {
    const word = query.data ? receiptWord(query.data) : 'receipt';
    const own = `finance.receipt_box.${key}`;
    return t(word === 'receipt' ? own : [`finance.receipt_box.${word}.${key}`, own], values ?? {});
  };

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.paymentReceipt(tenant?.id, paymentId) });
    onChanged?.();
  };

  type Press =
    | { kind: 'make' }
    | { kind: 'email' }
    | { kind: 'whatsapp'; win: Window | null }
    | { kind: 'resolve'; found: boolean };

  const action = useMutation({
    mutationFn: async (a: Press) => {
      const typed = email.trim().toLowerCase() || undefined;
      if (a.kind === 'make') return { a, r: await PaymentReceiptService.create(paymentId, 'later', typed) };
      if (a.kind === 'email') return { a, r: await PaymentReceiptService.sendEmail(paymentId, typed) };
      if (a.kind === 'resolve') return { a, r: await PaymentReceiptService.resolveUnsure(paymentId, a.found) };
      // WhatsApp has to open from the press itself, so its window opens first and gets its address after.
      try {
        return { a, r: await PaymentReceiptService.whatsapp(paymentId) };
      } catch (err) {
        a.win?.close();
        throw err;
      }
    },
    onSuccess: async ({ a, r }) => {
      setNotice(null);
      if (a.kind === 'email') setNotice(t('finance.receipt_box.sent_to', { email: r?.sent_to ?? '' }));
      if (a.kind === 'make') setNotice(t('finance.receipt_box.made_not_sent'));
      if (a.kind === 'whatsapp' && r?.token) {
        const p = await PaymentReceiptService.load(tenant!.id, paymentId).catch(() => query.data);
        const message = say('whatsapp_message', {
          studio: tenant?.name ?? '',
          number: p?.external_document_number ?? '',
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
  const sentLine = (): string | null => {
    if (box.state !== 'made') return null;
    if (box.sentAt && box.sentVia) return say(`sent_${box.sentVia}`, { date: when(box.sentAt) });
    return receiptNotSentIsKnown(payment) ? say('not_sent_yet') : null;
  };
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
              isLoading={busy && action.variables?.kind === 'make'}
              onClick={() => action.mutate({ kind: 'make' })}
            >
              {t('finance.receipt_box.make')}
            </Button>
          </div>
          {box.needsEmail && (
            <p className="text-xs text-muted-foreground">{t('finance.receipt_box.needs_email', { provider })}</p>
          )}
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
            <span>{say('receipt', { number: box.number ?? '' })}</span>
            {sentLine() && (
              <span className="text-muted-foreground">
                {' · '}
                {sentLine()}
              </span>
            )}
          </p>
          {openError && <p className="text-muted-foreground">{say('open_failed')}</p>}
          {!sendOpen ? (
            <span className="inline-flex flex-wrap gap-2">
              {box.canOpen && (
                <Button type="button" variant="primary" size="sm" onClick={openReceipt}>
                  {say('open')}
                </Button>
              )}
              <Button
                type="button"
                variant={box.sentAt || box.canOpen ? 'outline' : 'primary'}
                size="sm"
                disabled={busy}
                onClick={() => setSendOpen(true)}
              >
                {box.sentAt ? t('finance.receipt_box.send_again') : say('send')}
              </Button>
            </span>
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
              {box.canOpen && (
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
