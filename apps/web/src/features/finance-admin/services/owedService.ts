import { supabase } from '@/lib/supabase';
import { JobPaymentService } from '@/features/jobs/services/jobPaymentService';
import type { OwedItem } from '@shared/owed';

/**
 * Remind a client about one thing they owe, with the automatic OpalSwift email that carries
 * their pay link: a payment request's own "pay" email, or a class place's "complete your
 * enrolment" email (sent to the client's own address, the parent's for a child).
 * Returns the address it went to, when the server says.
 */
export async function sendOwedReminder(item: OwedItem): Promise<string | null> {
  if (item.kind === 'request' && item.requestId) {
    const result = await JobPaymentService.sendLink(item.requestId);
    return result.recipientEmail ?? null;
  }
  if (item.kind === 'class_place') {
    const { data, error } = await supabase.functions.invoke('send-admin-enrolment-link', {
      body: { engagementId: item.engagementId },
    });
    if (error) throw error;
    const body = (data ?? {}) as { success?: boolean; error?: string; warning?: string; emailSent?: boolean };
    if (body.error) throw new Error(body.error);
    if (body.emailSent === false) throw new Error(body.warning ?? 'email_failed');
    return null;
  }
  throw new Error('nothing_to_remind');
}
