import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

export type EmailPurpose = 'booking' | 'order' | 'enrolment';

/**
 * One grey line under a client's Email box saying what we send there (owner, 23 Dec 2026).
 * It says only what the email is for and makes no promise about other emails.
 * [[LAWYER: confirm]] docs/legal/AWAITING-LAWYER-REVIEW.md (email line on booking, shop and enrolment).
 */
export function EmailPurposeHint({ purpose, className }: { purpose: EmailPurpose; className?: string }) {
  const { t } = useTranslation();
  return (
    <p className={cn('text-xs text-muted-foreground', className)} data-testid="email-purpose-hint">
      {t(`legal.notice.email_${purpose}`)}
    </p>
  );
}
