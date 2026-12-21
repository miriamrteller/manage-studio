import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import { DEFAULT_LATE_CANCEL_HOURS } from '@shared/bookingChange';

/** Why a move or cancel did not go through (edge: change-booking). */
export type ChangeBookingProblem = 'taken' | 'too_late' | 'not_changeable' | 'failed';

export class ChangeBookingError extends Error {
  constructor(public readonly problem: ChangeBookingProblem) {
    super(problem);
    this.name = 'ChangeBookingError';
  }
}

async function call(body: Record<string, unknown>): Promise<{ starts_at?: string; ends_at?: string; emailed?: boolean }> {
  const { data, error } = await supabase.functions.invoke('change-booking', { body });
  const parsed = await parseFunctionInvokeBody(data, error);
  const code = parsed && typeof parsed.error === 'string' ? parsed.error : null;
  if (error || code) {
    const problem: ChangeBookingProblem =
      code === 'taken' || code === 'too_late' || code === 'not_changeable' ? code : 'failed';
    throw new ChangeBookingError(problem);
  }
  return (parsed ?? {}) as { starts_at?: string; ends_at?: string; emailed?: boolean };
}

/**
 * Move or cancel a booked appointment. The studio can move any booking to a free time; a client
 * can move or cancel their own up to the studio's late-cancel time. Payments are never touched.
 */
export const ChangeBookingService = {
  move(engagementId: string, startsAt: string, notifyClient = false) {
    return call({ action: 'move', engagement_id: engagementId, starts_at: startsAt, notify_client: notifyClient });
  },
  cancel(engagementId: string) {
    return call({ action: 'cancel', engagement_id: engagementId });
  },
  /** The studio's late-cancel time in hours. */
  async lateCancelHours(): Promise<number> {
    const res = (await call({ action: 'rules' })) as { late_cancel_hours?: unknown };
    return typeof res.late_cancel_hours === 'number' ? res.late_cancel_hours : DEFAULT_LATE_CANCEL_HOURS;
  },
};
