import { useId, useState } from 'react';
import { LinkStoppedBox } from '@/components/shared/LinkStoppedBox';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import { ClientPhotoShopError, ClientPhotoShopService, payDirectWays, type PhotoOrderRef } from '@/features/jobs/services/clientPhotoShopService';
import { methodAsksForProof, type PayDirectMethod } from '@shared/paymentMethods';
import { formatDueDate } from '@/features/jobs/lib/jobPaymentFormat';
import { payWaysLabel } from '@/features/jobs/lib/payDirectLabel';
import { formatCurrency } from '@shared/format';
import { CLIENT_PORTAL_PATH } from '@shared/appPaths';

import { queryKeys } from '@/lib/queryKeys';
import { PaidDirectDone, type PaidDirectState } from '@/features/pay-direct/PaidDirectDone';
import { PayPalPayButton } from '@/features/pay-direct/PayPalPayButton';
/**
 * The payment page of one photo order (owner, 22 Nov 2026): after sending the order from the
 * gallery, the client picks one of the ways the studio switched on (Bit, bank transfer, cash,
 * cheque), sees its details, and pays. Bit / bank transfer: the client sends a screenshot of
 * the payment here. Cash / cheque: the client confirms. Never required: the order waits for
 * the studio to record the payment either way.
 * Signed in from the photo shop: /dashboard/portal/photo-order/:engagementId/:orderId.
 * From the order email and the reminders, with no sign-in: /photo-order/:token (the order's
 * payment token opens this order's payment only; the gallery and downloads need sign-in).
 */
export default function PhotoOrderPaymentPage() {
  const { t, i18n } = useTranslation();
  const { engagementId = '', orderId = '', token = '' } = useParams();
  // From the order's email: the token opens this order's payment with no sign-in.
  const byLink = Boolean(token);
  const ref: PhotoOrderRef = byLink ? { token } : { engagementId, orderId };
  const queryClient = useQueryClient();
  const headingId = useId();
  const wayId = useId();
  const fileId = useId();
  const key = ['photo-order-payment', engagementId, orderId, token] as const;
  const page = useQuery({
    queryKey: key,
    queryFn: () => ClientPhotoShopService.payment(ref),
    enabled: byLink || Boolean(engagementId && orderId),
    // The studio's ways to pay as they are now, never a copy from a few minutes ago.
    refetchOnMount: 'always',
  });
  const data = page.data;
  const allWays = data ? payDirectWays(data) : [];
  const ways = allWays.map((w) => w.method);
  const [chosen, setChosen] = useState<PayDirectMethod | null>(null);
  // "Choose a different way" from the done screen opens the choice again.
  const [reopened, setReopened] = useState(false);
  const saved = data?.order.pay_method ?? null;
  const way: PayDirectMethod | null =
    chosen && ways.includes(chosen) ? chosen : saved && ways.includes(saved) ? saved : ways[0] ?? null;
  const details = allWays.find((w) => w.method === way)?.details ?? null;
  const needsProof = methodAsksForProof(way, allWays);

  const confirm = useMutation({
    mutationFn: (method: PayDirectMethod) => ClientPhotoShopService.chooseMethod(ref, method),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  const send = useMutation({
    mutationFn: (file: File) => ClientPhotoShopService.sendProof(ref, file, way ?? undefined),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: key });
      await queryClient.invalidateQueries({ queryKey: queryKeys.clientPhotoShop(engagementId) });
    },
  });
  const failed = send.error ?? confirm.error;
  const error = failed instanceof ClientPhotoShopError ? failed.code : failed ? 'server_error' : null;

  const back = (
    <Link to={CLIENT_PORTAL_PATH} className="text-sm font-medium underline">
      {t('pages.client_portal.photo_shop.payment_back')}
    </Link>
  );

  if (page.isLoading) return <div role="status" aria-live="polite">{t('common.loading')}</div>;
  // The order's emailed link that opens nothing (order removed or replaced): the polite box.
  if (byLink && (page.isError || !data)) return <LinkStoppedBox />;
  if (page.isError || !data) {
    return (
      <div className="space-y-3">
        <p role="alert" className="text-sm text-red-700">{t('pages.client_portal.photo_shop.payment_not_found')}</p>
        {back}
      </div>
    );
  }

  const o = data.order;
  const waiting = o.status === 'awaiting_payment';
  const money = formatCurrency(o.total_minor, o.currency, i18n.language);
  const summary = [formatDueDate(o.created_at, i18n.language), t('pages.client_portal.photo_shop.order_photos', { count: o.photo_count }), money].join(' · ');
  // The end of the client's part, as one clear screen (24 Dec 2026).
  const doneState: PaidDirectState | null =
    !waiting || !way || send.isPending
      ? null
      : needsProof
        ? o.proof_sent_at ? 'sent' : 'to_send'
        : saved === way && !reopened ? 'promised' : null;
  const fileInput = (
    <input
      id={fileId}
      type="file"
      accept="image/*"
      className="sr-only"
      disabled={send.isPending}
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) send.mutate(file);
      }}
    />
  );
  const errorLine = error && (
    <p role="alert" className="text-sm text-red-700">
      {t(`pages.client_portal.photo_shop.errors.${error}`, {
        defaultValue: t('pages.client_portal.photo_shop.errors.server_error'),
      })}
    </p>
  );

  if (doneState && doneState !== 'to_send' && way) {
    return (
      <div className="mx-auto max-w-lg space-y-4">
        <PaidDirectDone
          state={doneState}
          way={way}
          ways={allWays}
          price={money}
          isOrder
          next={t('pages.client_portal.photo_shop.payment_next')}
          summary={summary}
        >
          {!byLink && (
            <Link
              to={CLIENT_PORTAL_PATH}
              className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-button)] bg-primary px-4 py-2 font-medium text-on-primary no-underline hover:bg-primary-hover"
            >
              {t('pages.client_portal.photo_shop.payment_back')}
            </Link>
          )}
          {doneState === 'sent' ? (
            <label htmlFor={fileId} className="cursor-pointer text-center text-sm text-gray-600 underline">
              {t('pages.client_portal.photo_shop.proof_replace')}
              {fileInput}
            </label>
          ) : (
            <button type="button" className="text-center text-sm text-gray-600 underline" onClick={() => setReopened(true)}>
              {t('pay_direct.done.change_way')}
            </button>
          )}
        </PaidDirectDone>
        {errorLine}
      </div>
    );
  }

  return (
    <section aria-labelledby={headingId} className="mx-auto max-w-lg space-y-5">
      {back}
      <div className="space-y-1">
        <h1 id={headingId} className="text-xl font-semibold text-gray-900">
          {t('pages.client_portal.photo_shop.payment_title')}
        </h1>
        <p className="text-sm text-gray-600">
          {[data.studioName, formatDueDate(o.created_at, i18n.language), t('pages.client_portal.photo_shop.order_photos', { count: o.photo_count }), money]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>

      {!waiting ? (
        <p role="status" className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">
          {t('pages.client_portal.photo_shop.payment_recorded')}
        </p>
      ) : (
        <>
          {doneState === 'to_send' && way && (
            <PaidDirectDone state="to_send" way={way} ways={allWays} price={money} isOrder next={t('pages.client_portal.photo_shop.payment_next')} />
          )}
          {ways.length > 1 ? (
            <fieldset className="space-y-2 text-sm">
              <legend className="font-medium">{t('pages.client_portal.photo_shop.payment_choose')}</legend>
              <div className="flex flex-wrap gap-4">
                {ways.map((w) => (
                  <label key={w} className="flex items-center gap-2">
                    <input type="radio" name={wayId} value={w} checked={way === w} onChange={() => setChosen(w)} />
                    {payWaysLabel(t, [w], allWays)}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : way ? (
            <p className="text-sm font-medium">{payWaysLabel(t, [way], allWays)}</p>
          ) : (
            <p className="text-sm">{t('pages.client_portal.photo_shop.pay_direct_only')}</p>
          )}

          {way && (
            <div className="space-y-1 rounded-md border border-gray-200 bg-white p-3 text-sm text-gray-800">
              <p className="font-medium">{t('pages.client_portal.photo_shop.payment_amount', { price: money })}</p>
              {way === 'bit' && details && <p>{t('pages.client_portal.photo_shop.bit_to', { phone: details })}</p>}
              {way === 'paypal' && details && <PayPalPayButton name={details} amountMinor={o.total_minor} currency={o.currency} />}
              {way === 'bank' && <p>{t('pages.client_portal.photo_shop.bank_to')}</p>}
              {way !== 'bit' && way !== 'paypal' && details && <p className="whitespace-pre-line">{details}</p>}
            </div>
          )}

          {needsProof ? (
            <div className="space-y-2 text-sm">
              <h2 className="font-medium">{t('pages.client_portal.photo_shop.proof_heading')}</h2>
              {o.proof_sent_at ? (
                <p role="status" className="text-green-800">
                  {t('pages.client_portal.photo_shop.proof_sent', { date: formatDueDate(o.proof_sent_at, i18n.language) })}
                </p>
              ) : (
                <p className="text-gray-700">{t('pages.client_portal.photo_shop.proof_ask')}</p>
              )}
              <label htmlFor={fileId} className="inline-flex cursor-pointer items-center rounded-md border border-gray-300 bg-white px-3 py-2 font-medium">
                {o.proof_sent_at ? t('pages.client_portal.photo_shop.proof_replace') : t('pages.client_portal.photo_shop.proof_send')}
              </label>
              {fileInput}
              {send.isPending && <p role="status" className="text-gray-600">{t('pages.client_portal.photo_shop.proof_sending')}</p>}
            </div>
          ) : way ? (
            <div className="space-y-2 text-sm">
              {saved === way ? (
                <p role="status" className="text-green-800">
                  {t('pages.client_portal.photo_shop.payment_confirmed', { how: payWaysLabel(t, [way], allWays) })}
                </p>
              ) : (
                <Button variant="primary" isLoading={confirm.isPending} onClick={() => { setReopened(false); confirm.mutate(way); }}>
                  {t('pages.client_portal.photo_shop.payment_confirm')}
                </Button>
              )}
            </div>
          ) : null}
          {errorLine}

          {data.card_payments && o.pay_token && (
            <p className="text-sm">
              <a href={`/pay/${o.pay_token}`} className="font-medium underline">
                {t('pages.client_portal.photo_shop.pay_online_instead')}
              </a>
            </p>
          )}
          <p className="text-xs text-gray-500">{t('pages.client_portal.photo_shop.payment_next')}</p>
        </>
      )}
    </section>
  );
}
