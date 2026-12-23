import { supabase } from '@/lib/supabase';
import { JobPaymentService } from '@/features/jobs/services/jobPaymentService';
import { sendOwedReminder } from '@/features/finance-admin/services/owedService';
import { payLinkFor } from '@/features/finance-admin/lib/payLink';
import type { AskChoice } from './askChoices';

export interface AskResult {
  /** Where the email went; null when the server did not say. */
  sentTo: string | null;
  /** The client's own pay link, to copy or send on WhatsApp too (none for a class place). */
  payUrl: string | null;
  /** The request was made but the email could not go: the link is still there to send. */
  emailFailed: boolean;
}

/**
 * Ask a client to pay: makes the request when it is new (on their project, or on their hidden
 * pay-through record) and emails them their secure pay link. Nothing new for the client to sign
 * in to or fill in: the link opens their own payment.
 */
export async function askForPayment(input: {
  personId: string;
  choice: AskChoice;
  /** Words and amount for a new request (a project's remainder or something else). */
  label: string;
  amountMinor: number;
}): Promise<AskResult> {
  const { choice } = input;
  if (choice.kind === 'owed') {
    const sentTo = await sendOwedReminder(choice.item);
    return { sentTo, payUrl: choice.item.publicToken ? payLinkFor(choice.item.publicToken) : null, emailFailed: false };
  }
  const { data, error } = await supabase.rpc('ask_for_payment', {
    p_person_id: input.personId,
    p_label: input.label.trim(),
    p_amount_minor: input.amountMinor,
    ...(choice.kind === 'project' ? { p_engagement_id: choice.engagementId } : {}),
  });
  if (error) throw error;
  const made = (data ?? {}) as { request_id?: string; public_token?: string };
  if (!made.request_id) throw new Error('ask_for_payment: no request');
  const payUrl = made.public_token ? payLinkFor(made.public_token) : null;
  try {
    const sent = await JobPaymentService.sendLink(made.request_id);
    return { sentTo: sent.recipientEmail ?? null, payUrl, emailFailed: false };
  } catch {
    // The request stands (it shows in Owed to you); the studio can still send the link itself.
    return { sentTo: null, payUrl, emailFailed: true };
  }
}
