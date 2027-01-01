import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import { DEFAULT_LATE_CANCEL_HOURS } from '@shared/bookingChange';
import type { AvailableSlot } from './bookingService';

/** Why a move or cancel did not go through (edge: change-booking). */
export type ChangeBookingProblem = 'taken' | 'too_late' | 'not_changeable' | 'failed';

export class ChangeBookingError extends Error {
  constructor(public readonly problem: ChangeBookingProblem) {
    super(problem);
    this.name = 'ChangeBookingError';
  }
}

interface ChangeAnswer {
  starts_at?: string;
  ends_at?: string;
  emailed?: boolean;
  refund?: { amount_minor: number; currency: string; returned: boolean };
  slots?: AvailableSlot[];
}

/** `token`: the booking's own secure link, for a client who isn't signed in. */
async function call(body: Record<string, unknown>, token?: string | null): Promise<ChangeAnswer> {
  const { data, error } = await supabase.functions.invoke('change-booking', {
    body,
    ...(token ? { headers: { Authorization: `WaiverToken ${token}` } } : {}),
  });
  const parsed = await parseFunctionInvokeBody(data, error);
  const code = parsed && typeof parsed.error === 'string' ? parsed.error : null;
  if (error || code) {
    const problem: ChangeBookingProblem =
      code === 'taken' || code === 'too_late' || code === 'not_changeable' ? code : 'failed';
    throw new ChangeBookingError(problem);
  }
  return (parsed ?? {}) as ChangeAnswer;
}

/**
 * Move or cancel a booked appointment. The studio can move any booking to a free time; a client
 * can move or cancel their own up to the studio's late-cancel time. A move never touches payments;
 * a client's cancel gives the money back when the studio's booking settings say so (`refund`).
 */
export const ChangeBookingService = {
  move(engagementId: string, startsAt: string, notifyClient = false, token?: string | null) {
    return call({ action: 'move', engagement_id: engagementId, starts_at: startsAt, notify_client: notifyClient }, token);
  },
  cancel(engagementId: string, token?: string | null) {
    return call({ action: 'cancel', engagement_id: engagementId }, token);
  },
  /**
   * The free times this booking can move to (Israel dates, inclusive): the Book page's times,
   * worked out as if this booking weren't there, so it can move right next to where it is now.
   */
  async times(engagementId: string, range: { startDate: string; endDate: string }, token?: string | null): Promise<AvailableSlot[]> {
    const res = await call(
      { action: 'times', engagement_id: engagementId, start_date: range.startDate, end_date: range.endDate },
      token,
    );
    return res.slots ?? [];
  },
  /** Studio only: emails the client a code for one free booking of the same package. */
  inviteAgainFree(engagementId: string) {
    return call({ action: 'invite_again', engagement_id: engagementId });
  },
  /** The studio's late-cancel time in hours, and whether cancelling in time gives the money back. */
  async rules(): Promise<{ lateCancelHours: number; refundOnCancel: boolean }> {
    const res = (await call({ action: 'rules' })) as { late_cancel_hours?: unknown; refund_on_client_cancel?: unknown };
    return {
      lateCancelHours: typeof res.late_cancel_hours === 'number' ? res.late_cancel_hours : DEFAULT_LATE_CANCEL_HOURS,
      refundOnCancel: res.refund_on_client_cancel === true,
    };
  },
};
