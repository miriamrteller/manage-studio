import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { safeSignPath } from '../lib/bookingFlowPaths';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDueDate, payErrorText, statusBadgeVariant, statusI18nKey } from '../lib/jobPaymentFormat';
import { JobPaymentService } from '../services/jobPaymentService';
import { BackToPortalButton } from './BackToPortalButton';
import { PaymentNotThrough, PaymentSuccessful } from '@/features/card-payments/PaymentSuccessful';
import { PrivacyNotice } from '@/components/PrivacyNotice';
import { TermsTick, useTermsTick } from '@/components/legal/TermsTick';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { isPhoneBrowser } from '@/lib/tenantProviderRouting';
import { PayDirectChoice } from '@/features/pay-direct/PayDirectChoice';
import { ClassDiscountLines } from '@/features/enrolment/components/ClassDiscountLines';
import { CouponCodeBox } from '@/features/enrolment/components/ClassCouponBox';
import { useQueryClient } from '@tanstack/react-query';
import { formatCurrency } from '@shared/format';
import { isCollectable } from '@shared/jobPaymentRequestState';
import { languageOf } from '@shared/i18n/languages';
import { isPayLinkStopped } from '@shared/linkStopped';
import { LinkStoppedBox } from '@/components/shared/LinkStoppedBox';
import { friendlyError } from '@/lib/userError';
import { studioDate } from '@shared/studioTime';

import { queryKeys } from '@/lib/queryKeys';
interface Props {
  token: string;
  /** `result` query param set by the hosted page return URL. */
  result: string | null;
}

const POLL_MS = 3000;
const POLL_LIMIT = 40;

/**
 * /pay/:token — the client's view of one deposit/balance request. "Pay" asks
 * the backend for the hosted YPay page and redirects; coming back with
 * ?result=success polls until the webhook has marked the request paid.
 */
export function PublicPayRequest({ token, result }: Props) {
  const { t, i18n } = useTranslation();
  const [polls, setPolls] = useState(0);
  const [redirecting, setRedirecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "I agree to the terms" above Pay (owner, 22 Dec 2026; card company asks for it). Only when
  // the studio's published terms have loaded, so the client can always pay.
  const tickTarget = useTermsTick(true);
  const tickApplies = useIsReleased()('terms_before_pay') && tickTarget.applies;
  const [agreed, setAgreed] = useState(false);
  const [tickError, setTickError] = useState(false);
  // Straight from "Accept and pay deposit": the contract can be signed from here, now or later.
  const location = useLocation();
  // The contract link comes with the payment (bug 24 Dec 2026: it only lived in the navigation
  // state from the quote, so coming back from the card page lost it). The state is a fallback
  // for the first moment, before the payment has loaded.
  const stateSignPath = safeSignPath((location.state as { signPath?: unknown } | null)?.signPath);

  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.publicPayRequest(token),
    queryFn: () => JobPaymentService.publicRequest(token, 'get'),
    retry: false,
  });
  const request = query.data?.request ?? null;
  const signPath = request && request.contractSignPath !== undefined ? safeSignPath(request.contractSignPath) : stateSignPath;
  // One language for the whole page: the one it is shown in. Dates and amounts once followed the
  // studio's language, so a Hebrew page showed "20 Dec 2026" (bug 24 Dec 2026).
  const language = languageOf(i18n.language);
  const awaitingWebhook = result === 'success' && request !== null && request.status !== 'paid';

  useEffect(() => {
    if (!awaitingWebhook || polls >= POLL_LIMIT) return;
    const id = setTimeout(() => {
      setPolls((n) => n + 1);
      void query.refetch();
    }, POLL_MS);
    return () => clearTimeout(id);
  }, [awaitingWebhook, polls, query]);

  const pay = async (payWith?: 'bit') => {
    setError(null);
    if (tickApplies && !agreed) {
      setTickError(true);
      return;
    }
    setRedirecting(true);
    try {
      const res = await JobPaymentService.publicRequest(
        token,
        'create_charge',
        payWith === 'bit' ? { payWith: 'bit', isMobile: true } : {},
      );
      if (!res.pageUrl) throw new Error(t('pages.pay.noPage'));
      window.location.assign(res.pageUrl);
    } catch (err) {
      setRedirecting(false);
      setError(payErrorText(err instanceof Error ? err.message : '', request?.studio.name ?? '', t));
    }
  };

  if (query.isLoading) return <p className="p-6 text-center">{t('common.loading')}</p>;
  // A link that opens no payment (replaced or removed) gets the polite box, never a dead end.
  if (query.error && !isPayLinkStopped(query.error.message)) {
    return (
      <div className="space-y-3 p-6 text-center">
        <h1 className="sr-only">{t('pages.enrol_pay.title')}</h1>
        <p role="alert" className="text-error">{friendlyError(query.error, t)}</p>
        <Button variant="outline" onClick={() => void query.refetch()}>{t('common.try_again')}</Button>
      </div>
    );
  }
  if (!request) {
    return (
      <div className="p-4">
        <LinkStoppedBox />
      </div>
    );
  }

  const signLink = signPath && (
    <p className="text-sm">
      <Link to={signPath} className="underline">{t('pages.public_quote.next_steps.sign_contract')}</Link>
      <span className="text-muted-foreground"> · {t('pages.pay.sign_later')}</span>
    </p>
  );

  // Paid (our server says so), or back from the card page and waiting for that: the one shared
  // screen (bug 24 Dec 2026: a fresh payment must say "Payment successful", clearly).
  if (request.status === 'paid' || (awaitingWebhook && polls < POLL_LIMIT)) {
    const paidNow = result === 'success';
    return (
      <div className="mx-auto max-w-md space-y-3 p-4" lang={language}>
        <p className="text-center text-sm font-medium text-muted-foreground">{request.studio.name}</p>
        {request.status === 'paid' ? (
          <PaymentSuccessful
            state="paid"
            what={request.label}
            paid={{
              amountMinor: request.amountMinor,
              currency: request.currency,
              paidAt: paidNow ? null : request.paidAt,
            }}
          >
            {signLink}
            <BackToPortalButton variant="primary" />
          </PaymentSuccessful>
        ) : (
          <PaymentSuccessful state="checking" />
        )}
      </div>
    );
  }

  const collectable = isCollectable(request.status) && !request.jobCancelled;
  // Older responses have no flag: treat them as online (the previous behaviour).
  const onlineAvailable = request.onlinePaymentAvailable !== false;

  return (
    <div className="mx-auto max-w-md p-4" lang={language}>
      <Card>
        <CardHeader>
          <CardTitle>{request.studio.name}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <h1 className="text-lg font-medium">
            {/* The studio's own words, in the studio's language. */}
            <bdi lang={request.studio.language}>{request.label}</bdi>
          </h1>
          <ClassDiscountLines
            listAmountMinor={request.listAmountMinor}
            discounts={request.discounts}
            currency={request.currency}
            priceLabelKey="class_discounts.price"
          />
          <p className="text-2xl font-semibold" dir="ltr">
            {formatCurrency(request.amountMinor, request.currency, language)}
          </p>
          <p className="text-sm text-muted-foreground">
            {t(
              request.dueDate && request.dueDate.slice(0, 10) < studioDate()
                ? 'pages.pay.wasDue'
                : 'pages.jobs.payments.dueOn',
              { date: formatDueDate(request.dueDate, language) },
            )}
            {request.jobDate && ` · ${t('pages.pay.jobDate', { date: formatDueDate(request.jobDate, language) })}`}
          </p>
          {/* "Not sent" and "Link sent" are the studio's own words for its requests; the client sees only an outcome. */}
          {request.status !== 'pending' && request.status !== 'sent' && (
            <Badge variant={statusBadgeVariant(request.status)}>{t(statusI18nKey(request.status))}</Badge>
          )}

          {awaitingWebhook && polls >= POLL_LIMIT && (
            <p className="text-sm" aria-live="polite">{t('pages.pay.confirmLater')}</p>
          )}
          {/* The card try didn't go through: said politely, with Pay right below it. */}
          {result === 'failed' && collectable && <PaymentNotThrough />}
          {request.jobCancelled && <p className="text-sm text-error">{t('pages.pay.jobCancelled')}</p>}
          {!collectable && !request.jobCancelled && (
            <p className="text-sm text-muted-foreground">{t('pages.pay.notCollectable')}</p>
          )}

          {collectable && !awaitingWebhook && request.couponsOffered && (
            <CouponCodeBox
              onApply={async (code) => {
                const res = await JobPaymentService.applyPublicCoupon(token, code);
                if (res.coupon?.ok) queryClient.setQueryData(queryKeys.publicPayRequest(token), { request: res.request });
                return res.coupon ?? null;
              }}
            />
          )}
          {collectable && !awaitingWebhook && !onlineAvailable && (
            <p className="text-sm" role="note">{t('pages.pay.payStudioDirectly', { studio: request.studio.name })}</p>
          )}
          {collectable && !awaitingWebhook && onlineAvailable && (
            <>
              {request.maxInstallments > 1 && (
                <p className="text-sm text-muted-foreground">
                  {t('pages.pay.installmentsAvailable', { count: request.maxInstallments })}
                </p>
              )}
              {tickApplies && (
                <TermsTick
                  target={tickTarget}
                  checked={agreed}
                  onChange={(v) => {
                    setAgreed(v);
                    if (v) setTickError(false);
                  }}
                  termsLabel={t('legal.terms_tick.terms')}
                  showError={tickError}
                  testId="pay-terms-checkbox"
                />
              )}
              <Button variant="primary" fullWidth isLoading={redirecting} onClick={() => void pay()}>
                {t('pages.pay.payNow')}
              </Button>
              {/* Takbull on a phone: Bit opens the Bit app (one payment). */}
              {request.paymentProvider === 'takbull' && isPhoneBrowser() && (
                <Button variant="secondary" fullWidth isLoading={redirecting} onClick={() => void pay('bit')}>
                  {t('pages.pay.payWithBit')}
                </Button>
              )}
              {/* [[ACCOUNTANT: confirm]] The document type (receipt or tax invoice-receipt) follows the
                  studio's settings, so the note names neither (lawyer list row 52). */}
              <p className="text-xs text-muted-foreground">{t('pages.pay.invoiceNote')}</p>
              <PrivacyNotice purpose="payment" />
            </>
          )}
          {error && <p role="alert" className="text-sm text-error">{error}</p>}
          {/* The studio's own ways (Bit, bank transfer, cash, cheque): the client picks one. */}
          {collectable && !awaitingWebhook && <PayDirectChoice target={{ token }} alsoOnline={onlineAvailable} />}
          {signLink}
          {!awaitingWebhook && <BackToPortalButton asLink />}
        </CardContent>
      </Card>
    </div>
  );
}
