import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import { isBookingLetGo } from '@shared/linkStopped';

/** Confirms a booking with nothing to pay; `let_go` when its time was given up meanwhile. Throws on anything else. */
export async function confirmFreeBooking(input: { offeringId: string; engagementId: string; enrolmentToken: string }): Promise<'confirmed' | 'let_go'> {
  const { data, error } = await supabase.functions.invoke('create-checkout', {
    body: { offering_id: input.offeringId, engagement_id: input.engagementId, enrolment_token: input.enrolmentToken, confirm_free: true },
    headers: { Authorization: `WaiverToken ${input.enrolmentToken}` },
  });
  const parsed = (await parseFunctionInvokeBody(data, error)) as { alreadyPaid?: boolean; error?: string } | null;
  if (isBookingLetGo(parsed?.error)) return 'let_go';
  if (error || parsed?.error || !parsed?.alreadyPaid) throw new Error(parsed?.error ?? 'confirm failed');
  return 'confirmed';
}
