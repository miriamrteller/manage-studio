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
 * The receipt box on a payment (owner, 24 Dec 2026). One button, Send receipt: it makes the
 * receipt and sends it by email or WhatsApp (a clear press, never a side effect). Making it now and
 * sending it later is a small quiet link, not a button (owner, 24 Dec 13:23Z). Once made, Send
 * receipt sends that same one, as often as needed: a payment never gets a second receipt.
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

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.paymentReceipt(tenant?.id, paymentId) });
    onChanged?.();
  };

  // WhatsApp has to open from the press itself, so the window opens first and gets its address
  // once the invoicing service has made the receipt (a few seconds). If it takes longer, the
  // receipt waits under "not sent yet" and the studio presses Send receipt again.
  const waitUntilMade = async (): Promise<boolean> => {
    for (let i = 0; i < 10; i += 1) {
      await new Promise((r) => setTimeout(r, 3000));
      const p = await PaymentReceiptService.load(tenant!.id, paymentId);
      if (p && boxOf(p, tenant?.invoicing_provider).state === 'made') return true;
    }
    return false;
  };

  type Press =
    | { kind: 'create'; then: 'email' | 'later' }
    | { kind: 'create_whatsapp'; win: Window | null }
    | { kind: 'email' }
    | { kind: 'whatsapp'; win: Window | null }
    | { kind: 'resolve'; found: boolean };

  const action = useMutation({
    mutationFn: async (a: Press) => {
      const typed = email.trim().toLowerCase() || undefined;
      if (a.kind === 'create') return { a, r: await PaymentReceiptService.create(paymentId, a.then, typed) };
      if (a.kind === 'email') return { a, r: await PaymentReceiptService.sendEmail(paymentId, typed) };
      if (a.kind === 'resolve') return { a, r: await PaymentReceiptService.resolveUnsure(paymentId, a.found) };
      try {
        if (a.kind === 'create_whatsapp') {
          await PaymentReceiptService.create(paymentId, 'later', typed);
          if (!(await waitUntilMade())) {
            a.win?.close();
            return { a, r: null };
          }
        }
        return { a, r: await PaymentReceiptService.whatsapp(paymentId) };
      } catch (err) {
        a.win?.close();
        throw err;
      }
    },
    onSuccess: async ({ a, r }) => {
      setNotice(null);
      if (a.kind === 'email') setNotice(t('finance.receipt_box.sent_to', { email: r?.sent_to ?? '' }));
      if (a.kind === 'create' && a.then === 'email') {
        setNotice(t('finance.receipt_box.emailed_when_ready', { email: email.trim().toLowerCase() || query.data?.person?.email || '' }));
      }
      if (a.kind === 'create_whatsapp' && !r) setNotice(t('finance.receipt_box.whatsapp_when_ready'));
      if ((a.kind === 'whatsapp' || a.kind === 'create_whatsapp') && r?.token) {
        const p = await PaymentReceiptService.load(tenant!.id, paymentId).catch(() => query.data);
        const message = t('finance.receipt_box.whatsapp_message', {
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
            {!hasEmail && emailInput(t('finance.receipt_box.client_email'))}
            {!sendOpen ? (
              <Button type="button" variant="primary" size="sm" disabled={busy} onClick={() => setSendOpen(true)}>
                {t('finance.receipt_box.send')}
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy || (!hasEmail && !emailOk)}
                  isLoading={busy && action.variables?.kind === 'create'}
                  onClick={() => action.mutate({ kind: 'create', then: 'email' })}
                >
                  {t('finance.receipt_box.by_email')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy || (box.needsEmail && !emailOk)}
                  isLoading={busy && action.variables?.kind === 'create_whatsapp'}
                  onClick={() => action.mutate({ kind: 'create_whatsapp', win: window.open('', '_blank') })}
                >
                  {t('finance.receipt_box.by_whatsapp')}
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setSendOpen(false)}>
                  {t('finance.receipt_box.cancel')}
                </Button>
              </>
            )}
          </div>
          {/* The quiet way (owner, 24 Dec): a small link, not a button. */}
          <button
            type="button"
            className="block text-xs text-muted-foreground underline hover:text-foreground disabled:opacity-50"
            disabled={busy || (box.needsEmail && !emailOk)}
            onClick={() => action.mutate({ kind: 'create', then: 'later' })}
          >
            {t('finance.receipt_box.make_later')}
          </button>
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
            <span>{t('finance.receipt_box.receipt', { number: box.number ?? '' })}</span>
            <span className="text-muted-foreground">
              {' · '}
              {box.sentAt && box.sentVia
                ? t(`finance.receipt_box.sent_${box.sentVia}`, { date: when(box.sentAt) })
                : t('finance.receipt_box.not_sent_yet')}
            </span>
          </p>
          {openError && <p className="text-muted-foreground">{t('finance.receipt_box.open_failed')}</p>}
          {!sendOpen ? (
            <span className="inline-flex flex-wrap gap-2">
              {box.canOpen && (
                <Button type="button" variant="primary" size="sm" onClick={openReceipt}>
                  {t('finance.receipt_box.open')}
                </Button>
              )}
              <Button
              type="button"
              variant={box.sentAt || box.canOpen ? 'outline' : 'primary'}
              size="sm"
              disabled={busy}
              onClick={() => setSendOpen(true)}
            >
              {box.sentAt ? t('finance.receipt_box.send_again') : t('finance.receipt_box.send')}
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
