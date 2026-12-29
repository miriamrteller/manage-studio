import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { receiptForManualPaymentPossible } from '@shared/paymentReceipt';
import { isImportedPayment } from '@shared/importedReceipts';
import { supabase } from '@/lib/supabase';
import { queryKeys } from '@/lib/queryKeys';
import { useTenant } from '@/hooks/useTenant';

/**
 * Who a receipt is emailed to (owner, 29 Dec 2026): "Email to client" and "Email to me". The same
 * two boxes wherever a receipt is sent, and wherever a payment is recorded.
 */
export interface ReceiptEmails {
  client: boolean;
  me: boolean;
}

/** The tick on a payment being recorded (the studio always gets its own copy), and whether this client can get the email at all. */
export interface RecordedReceiptEmails {
  client: boolean;
  /** No email saved, or "No receipts or sign-in": the box is off for this payment, and not remembered as off. */
  clientCannot?: boolean;
}

/** Sending a receipt that is made: to the client, with a copy only when asked for. */
export const SEND_NOW: ReceiptEmails = { client: true, me: false };

/**
 * Pure: how the boxes start when a receipt is sent. For a payment from the studio's own sheet the
 * client starts unticked, every time (owner, 29 Dec 2026: "make imported payments from clients
 * default checked not to send to them"). Never remembered, so it changes nothing for new payments.
 */
export function sendStartsWith(payments: Array<{ provider_payment_ref?: string | null } | null | undefined>): ReceiptEmails {
  return { ...SEND_NOW, client: payments.length > 0 && payments.every((p) => !!p && !isImportedPayment(p)) };
}

/** What record-payment and record-job-payment get. Undefined: the boxes weren't shown, nothing is sent along. */
export function receiptEmailsBody(emails: RecordedReceiptEmails | undefined): Record<string, boolean> {
  if (!emails) return {};
  return {
    email_client: emails.client,
    ...(emails.clientCannot ? { client_cannot_get_it: true } : {}),
  };
}

/** Pure: why "Email to client" can't be ticked, if it can't. */
export function clientCannotGetIt(client: (ReceiptClient & { typing?: boolean }) | null | undefined): 'no_receipts' | 'no_email' | null {
  if (!client) return null;
  if (client.noReceipts) return 'no_receipts';
  return client.email || client.typing ? null : 'no_email';
}

/** Whether a payment recorded by hand gets a receipt from the studio's invoicing service. */
export { receiptForManualPaymentPossible as recordedPaymentGetsReceipt } from '@shared/paymentReceipt';

/** Where "Email to me" goes: the studio's own managers (resolveTenantAdminNotificationEmails on the server). */
export function useStudioAddresses(): string[] {
  const tenant = useTenant();
  const query = useQuery({
    queryKey: queryKeys.studioReceiptAddresses(tenant?.id),
    enabled: !!tenant?.id,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('email')
        .eq('tenant_id', tenant!.id)
        .contains('role', ['tenant_admin'])
        .eq('is_platform_support', false);
      if (error) throw error;
      const emails = ((data ?? []) as Array<{ email: string | null }>).map((r) => r.email?.trim().toLowerCase() ?? '');
      return [...new Set(emails.filter(Boolean))].sort();
    },
  });
  return query.data ?? [];
}

export interface ReceiptClient {
  /** Null: none is saved. */
  email: string | null;
  /** "No receipts or sign-in for this client". */
  noReceipts: boolean;
}

/** The client a payment is for: by their id, or by the enrolment, booking or project it is for. */
function useReceiptClient(who: { personId?: string | null; engagementId?: string | null }, on: boolean): ReceiptClient | null {
  const tenant = useTenant();
  const { personId, engagementId } = who;
  const query = useQuery({
    queryKey: queryKeys.receiptClient(tenant?.id, personId ?? `engagement:${engagementId ?? ''}`),
    enabled: on && !!tenant?.id && !!(personId || engagementId),
    queryFn: async (): Promise<ReceiptClient | null> => {
      let id = personId ?? null;
      if (!id) {
        const { data, error } = await supabase.from('engagements').select('person_id').eq('id', engagementId!).maybeSingle();
        if (error) throw error;
        id = (data as { person_id: string | null } | null)?.person_id ?? null;
      }
      if (!id) return null;
      const { data, error } = await supabase
        .from('people')
        .select('email, no_receipts_or_sign_in')
        .eq('tenant_id', tenant!.id)
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      const person = data as { email: string | null; no_receipts_or_sign_in: boolean | null } | null;
      return person ? { email: person.email?.trim() || null, noReceipts: person.no_receipts_or_sign_in === true } : null;
    },
  });
  return query.data ?? null;
}

export interface RecordedPaymentEmails {
  /** False: this studio's recorded payments get no receipt, so there is nothing to choose. */
  shown: boolean;
  /** "Email to client". */
  value: boolean;
  set: (value: boolean) => void;
  /** Null until who paid is known. */
  client: ReceiptClient | null;
  /** What to send with the payment; undefined when the boxes aren't shown. */
  toSend: RecordedReceiptEmails | undefined;
}

/**
 * "Email to client" on a payment being recorded: as the studio left it the last time (tenants.
 * receipt_email_client, on any device), ticked until it changes it.
 */
export function useRecordedPaymentEmails(who: {
  personId?: string | null;
  engagementId?: string | null;
  /** Someone not in the list yet, with the email being typed for them. */
  typedEmail?: string;
}): RecordedPaymentEmails {
  const tenant = useTenant();
  const shown = receiptForManualPaymentPossible(tenant?.invoicing_provider);
  const last = useQuery({
    queryKey: queryKeys.receiptEmailsLast(tenant?.id),
    enabled: shown && !!tenant?.id,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase
        .from('tenants')
        .select('receipt_email_client')
        .eq('id', tenant!.id)
        .maybeSingle();
      if (error) throw error;
      return (data as { receipt_email_client?: boolean } | null)?.receipt_email_client !== false;
    },
  });
  const [picked, setPicked] = useState<boolean | null>(null);
  const known = useReceiptClient(who, shown);
  const client = who.typedEmail !== undefined ? { email: who.typedEmail.trim() || null, noReceipts: false } : known;
  const value = picked ?? last.data ?? true;
  return { shown, value, set: setPicked, client, toSend: shown ? { client: value, ...(clientCannotGetIt(client) ? { clientCannot: true } : {}) } : undefined };
}
