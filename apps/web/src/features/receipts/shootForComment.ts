import type { PaymentForComment, QuoteForComment } from '@shared/receiptComment';

/**
 * What a receipt's comment can say of the shoot, project or appointment a payment is for: its
 * quote (title, date, "Notes for the client"), when it is booked, and where. Read with the
 * engagement, in one select. Never the project's own Notes: those are the studio's.
 */
export const SHOOT_FOR_COMMENT = 'booked_starts_at, quotes(title, shoot_date, notes, status, created_at), job_details(location)';

export interface ShootRow {
  booked_starts_at?: string | null;
  quotes?: QuoteForComment[] | null;
  job_details?: { location: string | null } | Array<{ location: string | null }> | null;
}

/** Pure: an engagement read with SHOOT_FOR_COMMENT, as the facts its receipts' comments use. */
export function shootForComment(shoot: ShootRow | null | undefined): Pick<PaymentForComment, 'quotes' | 'shootStartsAt' | 'location'> {
  const details = Array.isArray(shoot?.job_details) ? shoot?.job_details[0] : shoot?.job_details;
  return { quotes: shoot?.quotes ?? null, shootStartsAt: shoot?.booked_starts_at ?? null, location: details?.location ?? null };
}
