import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { EnrolmentPaymentSuccess } from '@/features/enrolment/components/EnrolmentPaymentSuccess';
import { paidFacts } from '@/features/enrolment/lib/paidFacts';
import { CheckoutPaymentShell } from '@/features/enrolment/components/CheckoutPaymentShell';
import { WaiverStep } from '@/features/enrolment/components/WaiverStep';
import { useCheckoutBootstrap } from '@/features/enrolment/hooks/useCheckoutBootstrap';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { supabase } from '@/lib/supabase';
import { formatOfferingPrice } from '@/lib/formatOfferingPrice';
import type { ConsentTemplate } from '@shared/schemas';
import { monthlyHintKey } from '@/features/enrolment/lib/monthlyHint';
import { TermPriceSummary } from '@/features/enrolment/components/TermPriceSummary';
import { ClassDiscountLines } from './ClassDiscountLines';
import { BookingLaterNote } from './BookingLaterNote';
import { ClassCouponBox } from './ClassCouponBox';
import type { AppointmentCalendarDetails, CheckoutChargePayload } from '@shared/checkout';
import { ConfirmFreeBooking } from './ConfirmFreeBooking';
import { BookingGoneBox } from './BookingGoneBox';
import { BookingCancelRule } from '@/features/scheduling/components/BookingCancelRule';
import { formatAppointmentWhen } from '@/features/scheduling/lib/formatAppointmentWhen';
import type { PayPlan } from '@shared/termPricing';
import { friendlyError } from '@/lib/userError';
import { isBookingCancelled, isBookingLetGo, isEnrolmentLinkStopped } from '@shared/linkStopped';
import { LinkStoppedBox } from '@/components/shared/LinkStoppedBox';
import { resendEnrolmentLink } from '@/features/enrolment/lib/enrolmentLinkResend';
import { keepPayLinkToken } from '@/features/enrolment/lib/payLinkToken';

interface TokenCompletionViewProps {
  engagementId: string;
  effectiveToken: string;
}

export function TokenCompletionView({ engagementId, effectiveToken }: TokenCompletionViewProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useCurrentUser();
  const [paid, setPaid] = useState(false);
  const [confirmedFree, setConfirmedFree] = useState(false);
  const [gone, setGone] = useState(false);
  const [cancelledHere, setCancelledHere] = useState(false);
  const [waiverComplete, setWaiverComplete] = useState(false);
  const [tokenStripped, setTokenStripped] = useState(false);
  const [showSlowLoadingHelp, setShowSlowLoadingHelp] = useState(false);

  const tokenInUrl = searchParams.get('t');
  const tokenReturnPath = `/enrol/pay/${encodeURIComponent(engagementId)}?t=${encodeURIComponent(effectiveToken)}`;

  const [payPlan, setPayPlan] = useState<PayPlan | null>(null);
  const bootstrap = useCheckoutBootstrap({
    phase: 'pay',
    mode: 'existing_engagement',
    engagementId,
    payPlan,
    enrolmentToken: effectiveToken,
    enabled: Boolean(engagementId && effectiveToken),
  });

  const context = bootstrap.context;
  // A coupon code the parent typed gives a new charge at the lower price.
  const [couponCharge, setCouponCharge] = useState<CheckoutChargePayload | null>(null);
  const charge = couponCharge ?? bootstrap.charge;

  useEffect(() => {
    if (tokenStripped || !tokenInUrl || !context) return;
    // Kept for this tab first, so a reload opens the same payment again.
    keepPayLinkToken(engagementId, tokenInUrl);
    const next = new URLSearchParams(searchParams);
    next.delete('t');
    setSearchParams(next, { replace: true });
    setTokenStripped(true);
  }, [tokenInUrl, context, tokenStripped, searchParams, setSearchParams, engagementId]);

  useEffect(() => {
    if (!bootstrap.isLoading) {
      setShowSlowLoadingHelp(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setShowSlowLoadingHelp(true);
    }, 8000);

    return () => window.clearTimeout(timer);
  }, [bootstrap.isLoading]);

  // Owner rule: nothing ever blocks payment. The form is offered only once the
  // class is paid (pending_waiver); before that the link goes straight to payment.
  const tokenShowWaiver = useMemo(
    () =>
      Boolean(
        context?.status === 'pending_waiver' &&
          context.waiverRequired &&
          !context.waiverAlreadySigned &&
          !waiverComplete &&
          context.template,
      ),
    [context, waiverComplete],
  );

  const waiverTemplate = context?.template as ConsentTemplate | null;

  if (bootstrap.isLoading) {
    return (
      <div className="max-w-lg mx-auto p-6 space-y-4 text-center">
        <p role="status">{t('common.loading')}</p>
        {showSlowLoadingHelp && (
          <div className="space-y-3 text-start">
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-300 rounded p-3">
              {t('pages.enrol_pay.slow_link_help')}
            </p>
            <Button variant="outline" className="w-full" onClick={() => void bootstrap.refetch()}>
              {t('common.retry', { defaultValue: 'Retry' })}
            </Button>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => {
                window.location.href = tokenReturnPath;
              }}
            >
              {t('pages.enrol_pay.reload_page')}
            </Button>
            <Button
              variant="ghost"
              className="w-full"
              onClick={() =>
                navigate('/login', {
                  state: { from: tokenReturnPath },
                })
              }
            >
              {t('pages.login.title', { defaultValue: 'Sign in' })}
            </Button>
          </div>
        )}
      </div>
    );
  }

  // The time was let go (not paid in time) or the booking was cancelled: pick another one.
  if (gone || isBookingLetGo(bootstrap.loadError)) return <BookingGoneBox why="gone" />;
  if (!cancelledHere && isBookingCancelled(bootstrap.loadError)) return <BookingGoneBox why="cancelled" />;

  // The link has run out or doesn't match: the polite box, with a fresh link one tap away.
  if (isEnrolmentLinkStopped(bootstrap.loadError)) {
    return (
      <div className="p-6">
        <LinkStoppedBox onSendNew={() => resendEnrolmentLink(effectiveToken)}>
          <Button variant="ghost" className="w-full" onClick={() => navigate('/login', { state: { from: tokenReturnPath } })}>
            {t('pages.login.title', { defaultValue: 'Sign in' })}
          </Button>
        </LinkStoppedBox>
      </div>
    );
  }

  if (bootstrap.loadError || !context) {
    return (
      <div className="max-w-lg mx-auto p-6 space-y-4">
        <p className="text-destructive">
          {friendlyError(bootstrap.loadError, t)}
        </p>
        <p className="text-sm text-gray-600">
          {t('pages.enrol_pay.error_recovery_help')}
        </p>
        <div className="space-y-2">
          <Button variant="outline" className="w-full" onClick={() => void bootstrap.refetch()}>
            {t('common.retry', { defaultValue: 'Retry' })}
          </Button>
          <Button
            variant="outline"
            className="w-full"
            onClick={() => {
              window.location.href = tokenReturnPath;
            }}
          >
            {t('pages.enrol_pay.reload_page')}
          </Button>
          <Button variant="ghost" className="w-full" onClick={() => navigate('/classes')}>
            {t('common.back')}
          </Button>
        </div>
      </div>
    );
  }

  const roles = user?.role ?? [];
  if (roles.includes('tenant_admin') || roles.includes('super_admin')) {
    return (
      <div className="max-w-lg mx-auto p-6 space-y-4">
        <p className="text-amber-800 bg-amber-50 border border-amber-300 rounded p-3">
          {t('pages.enrol_pay.admin_session_block', {
            defaultValue:
              'This completion link is for the guardian. Sign out of the admin account or open the link in a private window.',
          })}
        </p>
        <Button
          variant="outline"
          onClick={async () => {
            const tokenForRedirect = effectiveToken;
            await supabase.auth.signOut();
            const base = `/enrol/pay/${encodeURIComponent(context.engagementId)}`;
            const withToken = tokenForRedirect
              ? `${base}?t=${encodeURIComponent(tokenForRedirect)}`
              : base;
            window.location.href = withToken;
          }}
        >
          {t('pages.enrol_pay.sign_out_and_continue', { defaultValue: 'Sign out and continue' })}
        </Button>
      </div>
    );
  }

  // Paid or confirmed: read the booking again, now with the video link and what can be changed.
  const finished = () => {
    if (context.appointment) void bootstrap.refetch();
  };
  const alreadyPaid = context.alreadyComplete || paid || confirmedFree;
  if (alreadyPaid) {
    return (
      <EnrolmentPaymentSuccess
        appointment={context.appointment}
        what={context.className}
        paid={confirmedFree ? null : paidFacts({ justPaid: paid, context, charge })}
        justConfirmed={confirmedFree}
        manage={
          context.appointment
            ? {
                engagementId: context.engagementId,
                offeringId: context.offeringId,
                // Just paid here: confirmed, even while the page reads it again.
                status: paid || confirmedFree ? 'active' : context.status,
                token: effectiveToken,
                onChanged: (result) => {
                  if (result === 'moved') return bootstrap.refetch();
                  // Stay on "Your booking is cancelled", with what happens to the money.
                  setCancelledHere(true);
                },
              }
            : null
        }
        onClose={() => navigate('/classes')}
        closeLabel={t('common.close')}
      />
    );
  }

  if (tokenShowWaiver && waiverTemplate) {
    return (
      <div className="max-w-lg mx-auto space-y-6">
        <WaiverStep
          personId={context.personId}
          template={waiverTemplate}
          offeringId={context.offeringId}
          waiverToken={effectiveToken}
          studentName={context.studentName}
          className={context.className}
          isMinorStudent={context.isMinorStudent}
          onComplete={() => {
            setWaiverComplete(true);
            void bootstrap.refetch();
          }}
          onPrevious={() => navigate('/classes')}
          canGoBack
        />
      </div>
    );
  }

  if (!charge) {
    return (
      <div className="max-w-lg mx-auto p-6 space-y-4">
        <p className="text-destructive">{t('enrolment.payment_setup_failed')}</p>
        <Button variant="outline" onClick={() => void bootstrap.refetch()}>
          {t('common.retry', { defaultValue: 'Retry' })}
        </Button>
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-6">
      <h1 className="text-2xl font-bold">
        {charge.freeToConfirm ? t('pages.enrol_pay.confirm_title') : t('pages.enrol_pay.title')}
      </h1>
      {context.appointment && (
        <p className="font-medium">{formatAppointmentWhen(context.appointment.startsAt, i18n.language)}</p>
      )}

      {context.termPrice ? (
        <TermPriceSummary
          className={context.className}
          term={context.termPrice}
          currency={context.currency}
          busy={bootstrap.isFetching}
          onChoose={(plan) => {
            setCouponCharge(null);
            setPayPlan(plan);
          }}
          payNowMinor={couponCharge?.amountMinor ?? context.amountMinor}
        >
          <ClassDiscountLines
            listAmountMinor={couponCharge ? couponCharge.listAmountMinor : context.listAmountMinor}
            discounts={couponCharge ? couponCharge.discounts : context.discounts}
            currency={context.currency}
          />
        </TermPriceSummary>
      ) : (
        <div className="rounded-lg border border-gray-200 p-4 space-y-2">
          <p className="font-medium">{context.className}</p>
          <ClassDiscountLines
            listAmountMinor={couponCharge ? couponCharge.listAmountMinor : context.listAmountMinor}
            discounts={couponCharge ? couponCharge.discounts : context.discounts}
            currency={context.currency}
            monthly={context.billingMode === 'recurring' && context.billingInterval === 'monthly'}
          />
          <p className="text-sm text-gray-600">
            {t('pages.admin_enrol.amount_due')}:{' '}
            {formatOfferingPrice(t, couponCharge?.amountMinor ?? context.amountMinor, context.currency, i18n.language, {
              billing_mode: context.billingMode,
              billing_interval: context.billingInterval,
            })}
          </p>
          {context.billingMode === 'recurring' && context.billingInterval === 'monthly' && (
            <p className="text-xs text-gray-500">{t(monthlyHintKey(charge?.paymentProvider))}</p>
          )}
          <BookingLaterNote later={context.later} laterMinor={couponCharge ? (couponCharge.laterMinor ?? 0) : null} currency={context.currency} />
        </div>
      )}
      {charge.couponsOffered && (
        <ClassCouponBox
          classId={context.offeringId}
          engagementId={context.engagementId}
          enrolmentToken={effectiveToken}
          initialCode={searchParams.get('code') ?? ''}
          onCharge={setCouponCharge}
        />
      )}

      {charge.freeToConfirm ? (
        <ConfirmFreeBooking
          offeringId={context.offeringId}
          engagementId={context.engagementId}
          enrolmentToken={effectiveToken}
          onConfirmed={() => {
            setConfirmedFree(true);
            finished();
          }}
          onGone={() => setGone(true)}
        />
      ) : (
      <CheckoutPaymentShell
        key={`${context.termPrice?.plan ?? 'price'}-${charge.amountMinor ?? 'none'}`}
        classId={context.offeringId}
        engagementId={context.engagementId}
        enrolmentToken={effectiveToken}
        charge={charge}
        onPaid={() => {
          setPaid(true);
          finished();
        }}
        onPrevious={() => navigate('/classes')}
      />
      )}
      {context.appointment?.changeUntil && (charge.amountMinor ?? 0) > 0 && (
        <BookingCancelRule refunds={context.appointment.refundOnCancel === true} lateCancelHours={cancelHours(context.appointment)} />
      )}
    </div>
  );
}

function cancelHours(a: AppointmentCalendarDetails): number {
  if (!a.changeUntil) return 0;
  return Math.max(0, Math.round((new Date(a.startsAt).getTime() - new Date(a.changeUntil).getTime()) / 3_600_000));
}
