import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { RecordPaymentModal } from '@/features/finance/components/RecordPaymentModal';
import { isOwnWayMethod, type PayDirectMethod, type RecordMethod } from '@shared/paymentMethods';
import { formatDueDate } from '@/features/jobs/lib/jobPaymentFormat';
import { payByText } from '@/features/jobs/lib/payDirectLabel';
import { PayDirectService } from './payDirectService';
import { useStudioPayDirectWays } from './useStudioPayWays';

/**
 * Pure: the way the client picked, as a method the studio records (a cheque has none: cash is
 * the default). A studio's own way (Zelle …) is recorded as itself, while the studio offers it.
 */
export function recordMethodFor(method: PayDirectMethod | null | undefined): RecordMethod | null {
  if (isOwnWayMethod(method)) return method;
  if (method === 'bit') return 'bit';
  if (method === 'paypal') return 'paypal';
  if (method === 'bank') return 'bank_transfer';
  if (method === 'cash') return 'cash';
  return null;
}

export function enrolmentProofQueryKey(engagementId: string) {
  return ['enrolment-payment-proof', engagementId] as const;
}

/** The studio's view of what the client sent for one enrolment. */
export function useEnrolmentProof(engagementId: string) {
  return useQuery({
    queryKey: enrolmentProofQueryKey(engagementId),
    queryFn: () => PayDirectService.getEnrolmentProof(engagementId),
    staleTime: 60 * 1000,
  });
}

/**
 * What the client told the studio for an enrolment waiting for payment: the way they paid and
 * their payment screenshot (shown, and opens full size). Nothing when they sent nothing.
 */
export function EnrolmentProofPanel({ engagementId }: { engagementId: string }) {
  const { t, i18n } = useTranslation();
  const proof = useEnrolmentProof(engagementId).data;
  const studioWays = useStudioPayDirectWays();
  if (!proof || (!proof.payMethod && !proof.proofSentAt)) return null;

  return (
    <div className="space-y-2 rounded-md border border-green-200 bg-green-50 p-3 text-sm" data-testid="enrolment-payment-proof">
      <p className="font-medium text-green-900">
        {proof.proofSentAt
          ? t('pay_direct.studio.proof_sent', { date: formatDueDate(proof.proofSentAt, i18n.language) })
          : t('pay_direct.studio.way_chosen')}
        {proof.payMethod ? ` · ${payByText(t, proof.payMethod, studioWays)}` : ''}
      </p>
      {proof.imageUrl && (
        <a href={proof.imageUrl} target="_blank" rel="noreferrer" className="block w-fit">
          <img
            src={proof.imageUrl}
            alt={t('pay_direct.studio.screenshot_alt')}
            className="max-h-72 rounded border border-gray-200 bg-white object-contain"
          />
          <span className="mt-1 block font-medium underline">{t('pay_direct.studio.open_screenshot')}</span>
        </a>
      )}
    </div>
  );
}

/**
 * The studio confirms a payment the client made directly (Bit, bank transfer, cash): the
 * screenshot, then one button. The method and amount are filled in and can be changed.
 * Recording the payment confirms the enrolment (record-payment).
 */
export function ConfirmDirectPayment({
  engagementId,
  defaultAmountMinor,
  currency,
  onRecorded,
}: {
  engagementId: string;
  defaultAmountMinor?: number | null;
  currency?: string | null;
  onRecorded: () => void;
}) {
  const proofQuery = useEnrolmentProof(engagementId);
  if (proofQuery.isLoading) return null;
  const proof = proofQuery.data ?? null;
  const clientSaidPaid = Boolean(proof?.proofSentAt || proof?.payMethod);

  return (
    <div className="space-y-3">
      <EnrolmentProofPanel engagementId={engagementId} />
      <RecordPaymentModal
        engagementId={engagementId}
        defaultAmountMinor={defaultAmountMinor}
        currency={currency}
        defaultMethod={recordMethodFor(proof?.payMethod)}
        wording={clientSaidPaid ? 'confirm' : 'record'}
        // A class place: what is not paid now stays owed for that month (or term).
        partChoice
        onRecorded={onRecorded}
      />
    </div>
  );
}

/**
 * An enrolment waiting for payment, on the studio's screens: what the client sent (if anything)
 * and the button that opens the confirm form. "Confirm payment" once the client says they paid.
 */
export function PendingPaymentPrompt({ engagementId, onOpen }: { engagementId: string; onOpen: () => void }) {
  const { t } = useTranslation();
  const proof = useEnrolmentProof(engagementId).data ?? null;
  const clientSaidPaid = Boolean(proof?.proofSentAt || proof?.payMethod);
  return (
    <div className="space-y-2">
      <EnrolmentProofPanel engagementId={engagementId} />
      <Button variant={clientSaidPaid ? 'primary' : 'outline'} size="sm" onClick={onOpen}>
        {clientSaidPaid ? t('finance.record_payment.confirm_title') : t('finance.record_payment.open')}
      </Button>
    </div>
  );
}
