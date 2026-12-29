import { afterPaymentRecorded, receiptEmailsBody, type RecordedReceiptEmails } from '@/features/receipts/receiptEmails';
import { BaseService } from '@/services/base.service';
import { referenceBody } from '@/features/finance/lib/payerReference';
import type { ClassCouponResult } from '@shared/checkout';
import type { ClassDiscountLine } from '@shared/classCharge';
import type { JobPaymentRequestStatus } from '@shared/jobPayments';
import { recordMethodBody, type RecordMethod } from '@shared/paymentMethods';
import { supabase } from '@/lib/supabase';
import { functionInvokeErrorMessage, parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import type { Language } from '@shared/i18n/languages';

/**
 * Job (shoot) deposit/balance payment requests — thin client over
 * `job_payment_requests` (RLS: tenant admins manage, clients read their own)
 * plus the admin edge functions. Money never moves from here directly: charges,
 * manual payments and refunds all go through edge functions that write the
 * ledger (payments + audit_log) deterministically.
 */

export interface JobPaymentRequest {
  id: string;
  tenant_id: string;
  engagement_id: string;
  label: string;
  amount_minor: number;
  currency: string;
  due_date: string | null;
  status: JobPaymentRequestStatus;
  payment_id: string | null;
  sent_at: string | null;
  paid_at: string | null;
  max_installments: number;
  public_token: string;
  refunded_at: string | null;
  created_at: string;
  /** Paid in part: what it asked for before; amount_minor is then what was received. */
  original_amount_minor?: number | null;
  /** The rest of an earlier payment due that was paid in part. */
  rest_of_request_id?: string | null;
  class_card_id?: string | null;
  shop_order_id?: string | null;
  /** Joined from payments (admin only): invoice link + method for the paid row. */
  payment?: {
    id: string;
    payment_method: string | null;
    invoice_url: string | null;
    external_document_number: string | null;
    status: string;
    total_amount_minor?: number | null;
    refund_amount_minor?: number | null;
  } | null;
}

export interface JobPaymentRequestInput {
  label: string;
  amount_minor: number;
  due_date?: string | null;
  max_installments?: number;
}

export interface JobGalleryState {
  engagement_id: string;
  released: boolean;
  released_by_admin: boolean;
  all_paid: boolean;
  outstanding_minor: number;
  has_gallery: boolean;
  gallery_url: string | null;
}

const COLUMNS =
  'id, tenant_id, engagement_id, label, amount_minor, currency, due_date, status, payment_id, ' +
  'sent_at, paid_at, max_installments, public_token, refunded_at, created_at, ' +
  'original_amount_minor, rest_of_request_id, class_card_id, shop_order_id, ' +
  'payment:payments!job_payment_requests_payment_id_fkey(id, payment_method, invoice_url, external_document_number, status, total_amount_minor, refund_amount_minor)';

async function invoke<T>(name: string, body: Record<string, unknown>, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  const parsed = await parseFunctionInvokeBody(data, error);
  if (error || (parsed && typeof parsed.error === 'string')) {
    throw new Error(functionInvokeErrorMessage(error, parsed, fallback));
  }
  return (parsed ?? data) as T;
}

export class JobPaymentService extends BaseService {
  static async list(engagementId: string): Promise<JobPaymentRequest[]> {
    return this.withRetry(async () => {
      const { data, error } = await supabase
        .from('job_payment_requests')
        .select(COLUMNS)
        .eq('engagement_id', engagementId)
        .order('created_at', { ascending: true });
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as JobPaymentRequest[];
    }, 'JobPaymentService.list');
  }

  /** All requests for several jobs at once (client portal; RLS scopes rows to the caller). */
  static async listForEngagements(engagementIds: string[]): Promise<JobPaymentRequest[]> {
    if (engagementIds.length === 0) return [];
    return this.withRetry(async () => {
      const { data, error } = await supabase
        .from('job_payment_requests')
        .select(COLUMNS)
        .in('engagement_id', engagementIds)
        .order('created_at', { ascending: true });
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as JobPaymentRequest[];
    }, 'JobPaymentService.listForEngagements');
  }

  /** Same RPC Thread C calls from an accepted quote. */
  static async create(engagementId: string, requests: JobPaymentRequestInput[]): Promise<JobPaymentRequest[]> {
    const { data, error } = await supabase.rpc('create_job_payment_requests', {
      p_engagement_id: engagementId,
      p_requests: requests.map((r) => ({
        label: r.label.trim(),
        amount_minor: r.amount_minor,
        due_date: r.due_date ?? null,
        max_installments: r.max_installments ?? 1,
      })),
    });
    if (error) throw new Error(error.message);
    return (data ?? []) as JobPaymentRequest[];
  }

  static async update(
    id: string,
    patch: Partial<Pick<JobPaymentRequest, 'label' | 'amount_minor' | 'due_date' | 'max_installments'>>,
  ): Promise<void> {
    const { error } = await supabase.from('job_payment_requests').update(patch).eq('id', id);
    if (error) throw new Error(error.message);
  }

  static async setStatus(id: string, status: 'cancelled' | 'pending'): Promise<void> {
    const { error } = await supabase.from('job_payment_requests').update({ status }).eq('id', id);
    if (error) throw new Error(error.message);
  }

  static async sendLink(id: string): Promise<{ recipientEmail: string; paymentUrl: string }> {
    return invoke('send-job-payment-link', { request_id: id }, 'Could not send the payment link');
  }

  static async recordManualPayment(
    id: string,
    method: RecordMethod,
    note?: string,
    sendConfirmation?: boolean,
    /** Part of it (owner, 22 Dec 2026): the rest stays owed as a new payment due. */
    amountMinor?: number,
    /** PayPal only: the reference the studio typed (optional). */
    reference?: string,
    /** Who is emailed the receipt once it is made. */
    emails?: RecordedReceiptEmails,
  ): Promise<{ paymentId: string; leftMinor?: number }> {
    const result = await invoke<{ paymentId: string; leftMinor?: number }>(
      'record-job-payment',
      {
        request_id: id,
        ...recordMethodBody(method),
        note,
        ...referenceBody(method, reference ?? ''),
        ...(sendConfirmation === false ? { send_confirmation: false } : {}),
        ...receiptEmailsBody(emails),
        ...(amountMinor !== undefined ? { amount_minor: amountMinor } : {}),
      },
      'Could not record the payment',
    );
    afterPaymentRecorded(emails, result);
    return result;
  }

  /** amountMinor: a partial refund; omitted = refund what is left. */
  static async recordManualRefund(
    paymentId: string,
    reason?: string,
    amountMinor?: number,
    /** The refund form's key: the same refund pressed again is not given back twice. */
    requestKey?: string,
  ): Promise<{ refundPaymentId: string }> {
    return invoke(
      'process-refund',
      {
        payment_id: paymentId,
        reason,
        manual: true,
        ...(amountMinor !== undefined ? { amount_minor: amountMinor } : {}),
        ...(requestKey ? { request_key: requestKey } : {}),
      },
      'Could not record the refund',
    );
  }

  static async getGallery(engagementId: string): Promise<JobGalleryState> {
    const { data, error } = await supabase.rpc('get_client_job_gallery', { p_engagement_id: engagementId });
    if (error) throw new Error(error.message);
    return data as JobGalleryState;
  }

  static async releaseGallery(engagementId: string, release: boolean): Promise<JobGalleryState> {
    const { data, error } = await supabase.rpc('release_job_gallery', {
      p_engagement_id: engagementId,
      p_release: release,
    });
    if (error) throw new Error(error.message);
    return data as JobGalleryState;
  }

  /** Public pay page: a coupon code the client typed. A bad code comes back as a reason, never an error. */
  static async applyPublicCoupon(
    token: string,
    code: string,
  ): Promise<{ request: PublicJobPaymentRequest; coupon?: ClassCouponResult }> {
    return invoke('job-payment-request-public', { token, action: 'apply_coupon', code }, 'Payment request unavailable');
  }

  /** Public pay page (no session). */
  static async publicRequest(
    token: string,
    action: 'get' | 'create_charge' | 'status' = 'get',
    /** Takbull: pay with Bit; on a phone the link opens the Bit app. */
    options: { payWith?: 'bit'; isMobile?: boolean } = {},
  ): Promise<{ request: PublicJobPaymentRequest; pageUrl?: string }> {
    return invoke(
      'job-payment-request-public',
      {
        token,
        action,
        ...(options.payWith === 'bit' ? { pay_with: 'bit', is_mobile: options.isMobile === true } : {}),
      },
      'Payment request unavailable',
    );
  }

  static payUrlFor(token: string): string {
    return `${window.location.origin}/pay/${encodeURIComponent(token)}`;
  }
}

export interface PublicJobPaymentRequest {
  id: string;
  label: string;
  amountMinor: number;
  /** Before discounts; set only when there is a discount. */
  listAmountMinor?: number | null;
  /** Each discount behind amountMinor (the client's own discount, a coupon). */
  discounts?: ClassDiscountLine[];
  /** The studio has coupon codes: the page offers a box to type one. */
  couponsOffered?: boolean;
  currency: string;
  dueDate: string | null;
  status: JobPaymentRequestStatus;
  paidAt: string | null;
  maxInstallments: number;
  jobDate: string | null;
  jobCancelled: boolean;
  /** The job's contract link while it is still to sign (older responses: none). */
  contractSignPath?: string | null;
  studio: {
    name: string;
    language: Language;
    primaryColor: string | null;
    accentColor: string | null;
    logoUrl: string | null;
  };
  paymentProvider: string;
  /** False when the studio's payment provider cannot settle the request online (YPay / Grow only). */
  onlinePaymentAvailable?: boolean;
}
