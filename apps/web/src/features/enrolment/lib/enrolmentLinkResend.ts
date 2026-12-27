import { supabase } from '@/lib/supabase';

/**
 * "Email me a new link" from a class payment link that has stopped working. The old link,
 * even expired, is the only credential; the new link goes to the email on the studio's
 * record (send-admin-enrolment-link, action "resend"). It always answers ok.
 */
export async function resendEnrolmentLink(token: string): Promise<void> {
  const { error } = await supabase.functions.invoke('send-admin-enrolment-link', {
    body: { action: 'resend', token },
  });
  if (error) throw error;
}
