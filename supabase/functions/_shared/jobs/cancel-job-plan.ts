/**
 * What cancelling a shoot does to its payment requests — pure, no I/O.
 * Covered by apps/web/src/__tests__/cancel-job-plan.test.ts.
 *
 * Open requests (pending / sent) are cancelled so their pay links and
 * reminders stop. Paid money is left alone: the studio decides whether to
 * refund, using Refund on the payment.
 */
import type { JobPaymentRequestStatus } from "../email-dist/jobPayments.js";
import { isCollectable, paidMinor } from "../email-dist/jobPaymentRequestState.js";

export interface CancelPlanRequest {
  id: string;
  status: JobPaymentRequestStatus;
  amount_minor: number;
}

export interface CancelPlan {
  cancelRequestIds: string[];
  paidMinor: number;
}

export function planJobCancellation(requests: readonly CancelPlanRequest[]): CancelPlan {
  return {
    cancelRequestIds: requests.filter((r) => isCollectable(r.status)).map((r) => r.id),
    paidMinor: paidMinor(requests),
  };
}
