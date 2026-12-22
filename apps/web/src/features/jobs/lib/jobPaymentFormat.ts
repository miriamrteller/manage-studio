import { localeFor } from '@shared/format';
import type { JobPaymentRequestStatus } from '@shared/jobPayments';
import { requestedMinor } from '@shared/jobPaymentRequestState';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';

export function formatDueDate(isoDate: string | null, language: string): string {
  if (!isoDate) return '—';
  try {
    return new Intl.DateTimeFormat(localeFor(language), {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: STUDIO_TIME_ZONE,
    }).format(new Date(`${isoDate.slice(0, 10)}T12:00:00Z`));
  } catch {
    return isoDate;
  }
}

export function statusBadgeVariant(
  status: JobPaymentRequestStatus,
): 'default' | 'secondary' | 'success' | 'destructive' {
  switch (status) {
    case 'paid':
      return 'success';
    case 'cancelled':
    case 'refunded_manual':
      return 'destructive';
    case 'sent':
      return 'default';
    case 'pending':
      return 'secondary';
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

export function statusI18nKey(status: JobPaymentRequestStatus): string {
  return `pages.jobs.payments.status.${status}`;
}

/**
 * Starting total for a new payment request: the package price, less what is already
 * requested (pending, sent or paid). Null when nothing is left or the price is unknown.
 */
export function defaultRequestTotalMinor(
  packagePriceMinor: number | null | undefined,
  requests: ReadonlyArray<{ amount_minor: number; status: JobPaymentRequestStatus }>,
): number | null {
  if (packagePriceMinor == null || !Number.isFinite(packagePriceMinor) || packagePriceMinor <= 0) return null;
  const left = packagePriceMinor - requestedMinor(requests);
  return left > 0 ? left : null;
}

/**
 * Plain words for a failed "Pay now". Never shows a raw server message such as
 * "Internal error": the client always learns they can still pay the studio.
 */
export function payErrorText(message: string, studio: string, t: (key: string, opts?: Record<string, string>) => string): string {
  if (message.includes('online_payment_unavailable')) return t('pages.pay.payStudioDirectly', { studio });
  if (message.includes('Request is ') || message.includes('Job is cancelled')) return t('pages.pay.notCollectable');
  return t('pages.pay.pageUnavailable', { studio });
}
