import { RECEIPT_LANGUAGE_CLIENT_COLUMNS, clientReceiptLanguageChoice, type ReceiptLanguageClient } from '@shared/receiptLanguage';
import { useCallback, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { receiptForManualPaymentPossible } from '@shared/paymentReceipt';
import { isImportedPayment } from '@shared/importedReceipts';
import type { PaymentForComment } from '@shared/receiptComment';
import { useReceiptCommentStart } from '@/hooks/useReceiptCommentStart';
import { supabase } from '@/lib/supabase';
import { queryKeys } from '@/lib/queryKeys';
import { useTenant } from '@/hooks/useTenant';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { announceReceiptLater } from './justRecorded';
import { emailsClient, useReceiptSettings, type ClientReceiptEmail } from './receiptSettings';
import { SHOOT_FOR_COMMENT, shootForComment, type ShootRow } from './shootForComment';

/** Release list id: recording a payment and making its receipt are separate (owner, 29 Dec 2026). */
export const RECEIPT_LATER_RELEASE = 'receipt_later';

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
  /** No email saved, or "No receipts sent, and no sign-in": the box is off for this payment, and not remembered as off. */
  clientCannot?: boolean;
  /** "Make it now" (true) or "Make it later" (false). Left out: the choice wasn't shown, made now as before. */
  makeNow?: boolean;
  /** What the receipt says it is for, as the form showed it. */
  comment?: string;
}

/**
 * Pure: a payment from the studio's old system that is marked "Don't send to the client", as every
 * one is until the studio unticks it (owner, 29 Dec 2026).
 */
export function markedNotToSend(payment: {
  provider_payment_ref?: string | null;
  sheet_row?: Array<{ send_to_client?: boolean | null }> | null;
}): boolean {
  // Its row in the sheet is gone: nothing says not to send, and there is nothing to untick.
  const row = payment.sheet_row?.[0];
  return isImportedPayment(payment) && !!row && row.send_to_client !== true;
}

/** What record-payment and record-job-payment get. Undefined: the boxes weren't shown, nothing is sent along. */
export function receiptEmailsBody(emails: RecordedReceiptEmails | undefined): Record<string, boolean | string> {
  if (!emails) return {};
  return {
    email_client: emails.client,
    ...(emails.clientCannot ? { client_cannot_get_it: true } : {}),
    ...(emails.makeNow !== undefined ? { make_receipt: emails.makeNow } : {}),
    ...(emails.comment ? { receipt_comment: emails.comment } : {}),
  };
}

/**
 * After a payment is saved: one left for later shows its receipt box straight away (JustRecorded),
 * so Make receipt is one press. Every form that records a payment calls this with what it sent.
 */
export function afterPaymentRecorded(sent: RecordedReceiptEmails | undefined, result: { paymentId?: unknown } | null | undefined): void {
  if (sent?.makeNow === false && typeof result?.paymentId === 'string') announceReceiptLater(result.paymentId);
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
  /** "No receipts sent, and no sign-in, for this client". */
  noReceipts: boolean;
}

/** What the comment on its receipt starts from: the form's own item, or the enrolment it is for. */
export type PaidFor = Pick<PaymentForComment, 'offeringName' | 'requestLabel' | 'paid_for_period' | 'description' | 'paid_at'>;

interface PaymentIsFor {
  personId: string | null;
  client: ReceiptClient | null;
  /** The package, class or service of the enrolment, booking or project. */
  offeringName: string | null;
  /** What the comment can say of the shoot or project. */
  shoot: ReturnType<typeof shootForComment>;
  /** This client's own choice for receipt emails (people.receipt_email_client). */
  ownEmailChoice: ClientReceiptEmail;
  /** The receipt language chosen for this client, or their parent. */
  ownLanguage: string | null;
}

/** Who and what a payment is for: by the client's id, or by the enrolment, booking or project. */
function usePaymentIsFor(who: { personId?: string | null; engagementId?: string | null }, on: boolean) {
  const tenant = useTenant();
  const { personId, engagementId } = who;
  const known = !!(personId || engagementId);
  const query = useQuery({
    queryKey: queryKeys.receiptClient(tenant?.id, `${personId ?? ''}:${engagementId ?? ''}`),
    enabled: on && !!tenant?.id && known,
    queryFn: async (): Promise<PaymentIsFor> => {
      let id = personId ?? null;
      let offeringName: string | null = null;
      let shoot = shootForComment(null);
      if (engagementId) {
        const { data, error } = await supabase
          .from('engagements')
          .select(`person_id, offering:offerings(name), ${SHOOT_FOR_COMMENT}`)
          .eq('id', engagementId)
          .maybeSingle();
        if (error) throw error;
        const engagement = data as unknown as (ShootRow & { person_id: string | null; offering?: { name: string | null } | null }) | null;
        id ??= engagement?.person_id ?? null;
        offeringName = engagement?.offering?.name ?? null;
        shoot = shootForComment(engagement);
      }
      if (!id) return { personId: null, client: null, offeringName, shoot, ownEmailChoice: null, ownLanguage: null };
      const { data, error } = await supabase
        .from('people')
        .select('email, no_receipts_or_sign_in, receipt_email_client, ' + RECEIPT_LANGUAGE_CLIENT_COLUMNS)
        .eq('tenant_id', tenant!.id)
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      const person = data as unknown as ({ email: string | null; no_receipts_or_sign_in: boolean | null; receipt_email_client?: boolean | null } & ReceiptLanguageClient) | null;
      return {
        personId: person ? id : null,
        client: person ? { email: person.email?.trim() || null, noReceipts: person.no_receipts_or_sign_in === true } : null,
        offeringName,
        shoot,
        ownEmailChoice: person?.receipt_email_client ?? null,
        ownLanguage: clientReceiptLanguageChoice(person),
      };
    },
  });
  return {
    personId: query.data?.personId ?? null,
    client: query.data?.client ?? null,
    offeringName: query.data?.offeringName ?? null,
    shoot: query.data?.shoot ?? shootForComment(null),
    ownEmailChoice: query.data?.ownEmailChoice ?? null,
    ownLanguage: query.data?.ownLanguage ?? null,
    // A read that failed isn't one: its language is not known.
    loaded: !known || query.isSuccess,
  };
}

export interface RecordedPaymentEmails {
  /** False: this studio's recorded payments get no receipt, so there is nothing to choose. */
  shown: boolean;
  /** "Email to client". */
  value: boolean;
  set: (value: boolean) => void;
  /** Null until who paid is known. */
  client: ReceiptClient | null;
  /** The client, once they are in the list: whose details go on the receipt. */
  personId: string | null;
  /** Gets what saves a client detail still being typed (ClientReceiptDetailsBox). */
  onSaveDetails: (save: (() => Promise<boolean>) | null) => void;
  /**
   * Before the payment is recorded: saves those details, then gives what to send with it. One that
   * can't be saved yet never stops the payment: its receipt is left for later, because a receipt
   * can't be changed once it is made, and its box shows straight after with what was typed.
   */
  settle: () => Promise<RecordedReceiptEmails | undefined>;
  /** The comment on its receipt, as shown: the wording it starts with until the studio changes it. */
  comment: string;
  /** What the studio typed in it, to keep with the rest of the form; null while it is untouched. */
  commentTyped: string | null;
  setComment: (text: string | null) => void;
  /** What to send with the payment; undefined when the boxes aren't shown. */
  toSend: RecordedReceiptEmails | undefined;
  /** Null: the choice isn't shown (not released yet), the receipt is made as before. */
  makeNow: boolean | null;
  setMakeNow: (now: boolean) => void;
}

/**
 * The receipt of a payment being recorded: when it is made and "Email to client", as set in
 * Finance › Receipt settings (or the client's own choice), and its comment, filled in from what the payment
 * is for and changed with it until the studio types its own (owner, 29 Dec 2026: "prefilled
 * editable also for old docs, for sure for new shoots").
 */
export function useRecordedPaymentEmails(who: {
  personId?: string | null;
  engagementId?: string | null;
  /** Someone not in the list yet, with the email being typed for them. */
  typedEmail?: string;
  paidFor?: PaidFor;
}): RecordedPaymentEmails {
  const tenant = useTenant();
  const shown = receiptForManualPaymentPossible(tenant?.invoicing_provider);
  const choice = useIsReleased()(RECEIPT_LATER_RELEASE);
  const settings = useReceiptSettings(shown);
  const [picked, setPicked] = useState<boolean | null>(null);
  const [pickedNow, setMakeNow] = useState<boolean | null>(null);
  const isFor = usePaymentIsFor(who, shown);
  const client = who.typedEmail !== undefined ? { email: who.typedEmail.trim() || null, noReceipts: false } : isFor.client;
  // Both start from Finance › Receipt settings ("Make it later" to start, owner 29 Dec 2026), and
  // "Email to client" from this client's own choice where they have one.
  const value = picked ?? emailsClient(settings.data, isFor.ownEmailChoice);
  const makeNow = choice ? (pickedNow ?? settings.data?.makeNow ?? false) : null;

  const { startWith, known } = useReceiptCommentStart();
  const [typed, setTyped] = useState<string | null>(null);
  const start = startWith({
    ...who.paidFor,
    offeringName: who.paidFor?.offeringName ?? isFor.offeringName,
    ...isFor.shoot,
    paid_at: who.paidFor?.paid_at ?? new Date().toISOString(),
  }, { receipt_language: isFor.ownLanguage });
  const own = typed?.trim() || null;

  const detailsSave = useRef<(() => Promise<boolean>) | null>(null);
  const onSaveDetails = useCallback((save: (() => Promise<boolean>) | null) => {
    detailsSave.current = save;
  }, []);
  const toSend: RecordedReceiptEmails | undefined = shown
    ? {
        client: value,
        ...(clientCannotGetIt(client) ? { clientCannot: true } : {}),
        ...(makeNow !== null ? { makeNow } : {}),
        // Made now: what is shown is what the receipt says, once everything it is made of was read.
        // Made later: only what was typed. The server writes the rest when it makes the receipt, so
        // it follows a language or a detail changed by then.
        ...(own && own !== start ? { comment: own } : makeNow !== false && known && isFor.loaded ? { comment: start } : {}),
      }
    : undefined;
  const settle = async () => {
    const saved = !detailsSave.current || (await detailsSave.current());
    return saved || !toSend ? toSend : { ...toSend, makeNow: false };
  };
  return {
    shown,
    value,
    set: setPicked,
    client,
    personId: who.typedEmail !== undefined ? null : isFor.personId,
    onSaveDetails,
    settle,
    makeNow,
    setMakeNow,
    comment: typed ?? start,
    commentTyped: typed,
    setComment: setTyped,
    toSend,
  };
}
