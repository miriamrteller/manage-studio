import { useState } from 'react';
import { cardPaidFacts } from '../lib/paidFacts';
import type { PaidFacts } from '@/features/card-payments/PaymentSuccessful';
import { useTranslation } from 'react-i18next';
import type { Engagement } from '@shared/schemas';
import type { CheckoutChargePayload } from '@shared/checkout';
import { EnrolmentPaymentForm } from './EnrolmentPaymentForm';
import { StepBackButton } from './StepBackButton';
import { EnrolmentTermsConsent } from './EnrolmentTermsConsent';
import { formatOfferingPrice } from '@/lib/formatOfferingPrice';
import { monthlyHintKey } from '../lib/monthlyHint';
import { ClassDiscountLines } from './ClassDiscountLines';
import { ClassCouponBox } from './ClassCouponBox';

export interface StepCheckoutProps {
  enrolmentData: Partial<Engagement>;
  checkoutEnrolmentId: string | null;
  checkoutCharge: CheckoutChargePayload | null;
  checkoutError: string | null;
  isPreparing: boolean;
  requireAuth: boolean;
  /** 'guardian' when a parent enrols a child under 18 (recorded with the terms acceptance). */
  acceptedByRole?: 'self' | 'guardian';
  studentName?: string;
  /** After a confirmed payment: what the card was charged (null when nothing was charged here). */
  onPaymentSuccess: (paid: PaidFacts | null) => void;
  onPrevious: () => void;
  canGoBack?: boolean;
}

export function StepCheckout({
  enrolmentData,
  checkoutEnrolmentId,
  checkoutCharge: preparedCharge,
  checkoutError,
  isPreparing,
  requireAuth,
  acceptedByRole = 'self',
  studentName,
  onPaymentSuccess,
  onPrevious,
  canGoBack = true,
}: StepCheckoutProps) {
  const { t, i18n } = useTranslation();
  // A coupon code the parent typed gives a new charge at the lower price.
  const [couponCharge, setCouponCharge] = useState<CheckoutChargePayload | null>(null);
  const checkoutCharge = couponCharge ?? preparedCharge;

  if (!enrolmentData.offering_id || !enrolmentData.season_id) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-destructive" role="alert">
          {t('enrolment.missing_class_or_term')}
        </p>
        <StepBackButton onPrevious={onPrevious} canGoBack={canGoBack} className="w-full" />
      </div>
    );
  }

  if (checkoutError) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-destructive" role="alert">
          {checkoutError}
        </p>
        <StepBackButton onPrevious={onPrevious} canGoBack={canGoBack} className="w-full" />
      </div>
    );
  }

  if (isPreparing || !checkoutEnrolmentId) {
    return (
      <div className="space-y-4">
        <p role="status">{t('common.loading')}</p>
        <StepBackButton onPrevious={onPrevious} canGoBack={canGoBack} className="w-full" />
      </div>
    );
  }

  const isMonthly =
    checkoutCharge?.billingMode === 'recurring' && checkoutCharge?.billingInterval === 'monthly';

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t('enrolment.checkout_desc')}</p>
      {checkoutCharge?.amountMinor != null && checkoutCharge.currency && (
        <div className="rounded-lg bg-muted/40 px-3 py-2 space-y-1">
          <ClassDiscountLines
            listAmountMinor={checkoutCharge.listAmountMinor}
            discounts={checkoutCharge.discounts}
            currency={checkoutCharge.currency}
            monthly={isMonthly}
          />
          <p className="text-sm font-medium">
            {t('enrolment.checkout_total')}:{' '}
            {formatOfferingPrice(
              t,
              checkoutCharge.amountMinor,
              checkoutCharge.currency,
              i18n.language,
              {
                billing_mode: checkoutCharge.billingMode,
                billing_interval: checkoutCharge.billingInterval,
              },
            )}
          </p>
          {isMonthly && (
            <p className="text-xs text-muted-foreground">{t(monthlyHintKey(checkoutCharge?.paymentProvider))}</p>
          )}
          {checkoutCharge.couponsOffered && (
            <ClassCouponBox
              classId={enrolmentData.offering_id}
              engagementId={checkoutEnrolmentId}
              onCharge={setCouponCharge}
            />
          )}
        </div>
      )}
      <EnrolmentTermsConsent
        engagementId={checkoutEnrolmentId}
        studentPersonId={enrolmentData.person_id ?? null}
        studentName={studentName}
        acceptedByRole={acceptedByRole}
        // Paying at the studio: nothing is paid online, so the button reserves the place.
        continueLabel={checkoutCharge?.paymentProvider === 'offline' ? t('legal.enrolment.reserve') : undefined}
      >
        <EnrolmentPaymentForm
          key={checkoutCharge?.amountMinor ?? 'none'}
          classId={enrolmentData.offering_id}
          engagementId={checkoutEnrolmentId}
          requireAuth={requireAuth}
          preloadedCharge={checkoutCharge}
          onPaid={() => onPaymentSuccess(cardPaidFacts(checkoutCharge))}
          onPrevious={onPrevious}
        />
      </EnrolmentTermsConsent>
    </div>
  );
}
