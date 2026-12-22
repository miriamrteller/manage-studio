import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { TermsTick, useTermsTick } from '@/components/legal/TermsTick';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { chargeToCheckoutIntent, type CheckoutChargePayload } from '@shared/checkout';
import { ProviderCheckoutShell } from './EnrolmentCheckoutShells';

export interface CheckoutPaymentShellProps {
  classId: string;
  engagementId: string;
  enrolmentToken?: string;
  charge: CheckoutChargePayload;
  onPaid: () => void;
  onPrevious: () => void;
}

export function CheckoutPaymentShell({
  classId,
  engagementId,
  enrolmentToken,
  charge,
  onPaid,
  onPrevious,
}: CheckoutPaymentShellProps) {
  const { t } = useTranslation();
  const intent = chargeToCheckoutIntent(charge);
  // /enrol/pay (a booking from /book, a guest sign-up, a link to pay what is owed): the same
  // "I agree to the terms" tick as pay links, before the payment shows (lawyer list row 62).
  // Not when paying at the studio (nothing is paid here), and never if the terms can't load.
  const tickTarget = useTermsTick(true);
  const tickApplies =
    useIsReleased()('terms_before_pay') && tickTarget.applies && intent.paymentProvider !== 'offline';
  const [agreed, setAgreed] = useState(false);
  const [continued, setContinued] = useState(false);
  const [tickError, setTickError] = useState(false);

  useEffect(() => {
    if (intent.mockCompleted) {
      onPaid();
    }
  }, [intent.mockCompleted, onPaid]);

  if (intent.mockCompleted) {
    return <p role="status">{t('common.loading')}</p>;
  }

  if (tickApplies && !continued) {
    return (
      <div className="space-y-4 rounded-lg border p-4">
        <TermsTick
          target={tickTarget}
          checked={agreed}
          onChange={(v) => {
            setAgreed(v);
            if (v) setTickError(false);
          }}
          termsLabel={t('legal.terms_tick.terms')}
          showError={tickError}
          testId="enrol-pay-terms-checkbox"
        />
        <Button
          type="button"
          variant="primary"
          fullWidth
          onClick={() => (agreed ? setContinued(true) : setTickError(true))}
        >
          {t('legal.enrolment.continue')}
        </Button>
      </div>
    );
  }

  return (
    <ProviderCheckoutShell
      classId={classId}
      engagementId={engagementId}
      enrolmentToken={enrolmentToken}
      paymentProvider={intent.paymentProvider}
      mockPending={intent.mockPending}
      clientSecret={intent.clientSecret}
      publishableKey={intent.publishableKey}
      amountMinor={intent.amountMinor}
      currency={intent.currency}
      mockPaymentRef={intent.mockPaymentRef}
      pageUrl={intent.pageUrl}
      billingMode={intent.billingMode}
      billingInterval={intent.billingInterval}
      offlineInstructions={intent.offlineInstructions}
      onlinePaymentNotSetUp={intent.onlinePaymentNotSetUp}
      onPaid={onPaid}
      onPrevious={onPrevious}
    />
  );
}
