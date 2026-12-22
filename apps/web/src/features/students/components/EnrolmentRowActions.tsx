import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { EnrolmentStatusAction, type EnrolmentLinkContext } from '@/features/enrolment/components/EnrolmentStatusAction';
import { CANCELLABLE_PRE_PAYMENT_STATUSES, type EngagementStatus } from '@shared/enrolmentStatuses';
import { canCancelPrePaymentEnrolment } from '@/features/enrolment/lib/enrolmentTransitions';
import { isPendingEnrolmentActionStatus } from '@/features/enrolment/lib/pendingEnrolmentAction';
export const ENROLMENT_STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  active: { bg: 'var(--color-success-light)', text: 'var(--color-success)' },
  pending_payment: { bg: 'var(--color-warning-light)', text: 'var(--color-warning)' },
  admin_review: { bg: 'var(--color-warning-light)', text: 'var(--color-warning)' },
  pending_offer: { bg: 'var(--color-info-light)', text: 'var(--color-info-active)' },
  waitlisted: { bg: 'var(--color-info-light)', text: 'var(--color-info-active)' },
  cancelled: { bg: 'var(--color-neutral-100)', text: 'var(--color-text-secondary)' },
  withdrawn: { bg: 'var(--color-neutral-100)', text: 'var(--color-text-secondary)' },
  pending_waiver: { bg: 'var(--color-warning-light)', text: 'var(--color-warning)' },
};

/** An ACTIVE (paid) enrolment can be cancelled too; that also stops its monthly plan. */
export function canCancelActiveEnrolment(status: string): boolean {
  return status === 'active';
}

export function canShowCancelEnrolment(status: string): boolean {
  if (canCancelActiveEnrolment(status)) return true;
  if (
    !CANCELLABLE_PRE_PAYMENT_STATUSES.includes(
      status as (typeof CANCELLABLE_PRE_PAYMENT_STATUSES)[number],
    )
  ) {
    return false;
  }
  return canCancelPrePaymentEnrolment({
    status: status as EngagementStatus,
    paymentReceivedAt: null,
    hasSucceededPayment: false,
  }).allowed;
}

interface EnrolmentRowActionsProps {
  className: string;
  status: string;
  engagementId?: string;
  ageOverrideAt?: string | null;
  billingLabel?: string | null;
  onCancel?: () => void;
  linkContext?: EnrolmentLinkContext;
}

export function EnrolmentRowActions({
  className,
  status,
  engagementId,
  ageOverrideAt,
  billingLabel,
  onCancel,
  linkContext,
}: EnrolmentRowActionsProps) {
  const { t } = useTranslation();
  const showCancel = onCancel != null && canShowCancelEnrolment(status);
  const colors = ENROLMENT_STATUS_COLORS[status] ?? ENROLMENT_STATUS_COLORS.cancelled;
  const showCompletionAction = Boolean(engagementId && isPendingEnrolmentActionStatus(status));

  return (
    <li className="py-2 flex justify-between items-center gap-3">
      <span className="font-medium">{className}</span>
      <div className="flex items-center gap-2 flex-shrink-0">
        {ageOverrideAt && (
          <span className="px-2 py-0.5 rounded text-xs font-medium bg-purple-100 text-purple-800">
            {t('pages.enrolment.age_exception_badge')}
          </span>
        )}
        {showCompletionAction && engagementId ? (
          <EnrolmentStatusAction
            status={status}
            engagementId={engagementId}
            size="sm"
            audience="admin"
            linkContext={linkContext}
          />
        ) : (
          <span
            className="px-2 py-0.5 rounded text-xs font-medium"
            style={{ backgroundColor: colors.bg, color: colors.text }}
          >
            {t(`pages.portal.enrolment_status.${status}`, status.replace('_', ' '))}
          </span>
        )}
        {billingLabel && <span className="text-xs text-gray-500">{billingLabel}</span>}
        {showCancel && (
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            {t('pages.students.cancel_enrolment_button')}
          </Button>
        )}
      </div>
    </li>
  );
}