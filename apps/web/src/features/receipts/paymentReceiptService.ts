import { RECEIPT_LANGUAGE_CLIENT_COLUMNS, type ReceiptLanguageClient } from '@shared/receiptLanguage';
import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import type { ReceiptEmails } from './receiptEmails';
import { SHOOT_FOR_COMMENT, type ShootRow } from './shootForComment';
import type { ReceiptBox, ReceiptPaymentFacts, ReceiptRefusal } from '@shared/paymentReceipt';

/**
 * The receipt box on every payment (owner, 24 Dec 2026). Every press goes through the
 * admin-resend-document Edge Function, which checks the same rule (@shared/paymentReceipt).
 */

export const RECEIPT_BOX_RELEASE = 'receipt_send_later';

export interface ReceiptPayment extends ReceiptPaymentFacts {
  id: string;
  provider_payment_ref?: string | null;
  total_amount_minor: number;
  currency: string;
  /** The comment for its receipt, when the studio changed the one it starts with. */
  document_comment?: string | null;
  offering?: { name: string | null } | null;
  engagement?: ({ offering: { name: string | null } | null } & ShootRow) | null;
  description?: string | null;
  paid_for_period?: string | null;
  /** When the studio's own copy last went. */
  studio_sent_at?: string | null;
  /** When it went couldn't be read just now. */
  studio_sent_unknown?: boolean;
  /** Its row in the studio's sheet, when it was imported. */
  sheet_row?: Array<{ id?: string; extra?: unknown; send_to_client?: boolean | null }> | null;
  /** The payment on a project it paid ("Deposit"). */
  request?: Array<{ label: string | null }> | null;
  own_request?: { label: string | null } | null;
  person: {
    id: string;
    name: string | null;
    email: string | null;
    /** "No receipts sent, and no sign-in, for this client": made and opened, never sent. */
    no_receipts_or_sign_in?: boolean;
    /** The receipt language chosen for this client, and for the parent who holds their account. */
    receipt_language?: string | null;
    account?: ReceiptLanguageClient['account'];
    /** This client's own choice for receipt emails: null = Receipt settings. */
    receipt_email_client?: boolean | null;
  } | null;
}

/** A refusal from the server, or "failed" when nothing readable came back. */
export type ReceiptPressRefusal = ReceiptRefusal | 'failed';

export class ReceiptActionError extends Error {
  constructor(readonly reason: ReceiptPressRefusal) {
    super(reason);
    this.name = 'ReceiptActionError';
  }
}

type ActionResult = {
  ok: true;
  box: ReceiptBox;
  sent_to?: string;
  /** The studio's own addresses, when its copy went. */
  copy_to?: string[];
  copy_failed?: boolean;
  token?: string; phone?: string | null;
  name?: string | null;
};

async function call(body: Record<string, unknown>): Promise<ActionResult> {
  const { data, error } = await supabase.functions.invoke('admin-resend-document', { body });
  const parsed = (await parseFunctionInvokeBody(data, error)) as
    | (ActionResult & { reason?: never })
    | { ok: false; reason: ReceiptPressRefusal }
    | null;
  if (parsed && 'ok' in parsed && parsed.ok) return parsed;
  const reason = parsed && 'reason' in parsed && parsed.reason ? parsed.reason : 'failed';
  throw new ReceiptActionError(reason);
}

/** The audit line the server writes, and goes by, whenever the studio's own copy went out. */
const STUDIO_COPY_SENT = 'payment_document_admin_email_sent';

export const PaymentReceiptService = {
  /** When the studio's own copy last went: with "Email me every receipt", or by "Send to me". Null: never. */
  async studioCopySentAt(tenantId: string, paymentId: string): Promise<string | null> {
    const { data, error } = await supabase
      .from('audit_log')
      .select('created_at')
      .eq('tenant_id', tenantId)
      .eq('action', STUDIO_COPY_SENT)
      .eq('entity_id', paymentId)
      .order('created_at', { ascending: false })
      .limit(1);
    if (error) throw error;
    return (data as Array<{ created_at: string }> | null)?.[0]?.created_at ?? null;
  },

  async load(tenantId: string, paymentId: string): Promise<ReceiptPayment | null> {
    const { data, error } = await supabase
      .from('payments')
      .select(
        'id, status, charge_type, provider, provider_payment_ref, payment_method, external_document_id, external_document_number, invoice_url, document_pdf_path, ' +
          'document_sent_at, document_sent_via, document_send_after_issue, issued_document_kind, paid_at, total_amount_minor, currency, document_comment, ' +
          `description, paid_for_period, offering:offerings(name), engagement:engagements!payments_engagement_id_fkey(offering:offerings(name), ${SHOOT_FOR_COMMENT}), sheet_row:imported_income!imported_income_payment_id_fkey(id, extra, send_to_client), own_request:job_payment_requests!payments_job_payment_request_id_fkey(label), request:job_payment_requests!job_payment_requests_payment_id_fkey(label), ` +
          'document_queue(status, document_kind, created_at, last_error), ' +
          'person:people!payments_person_id_fkey(id, name, email, no_receipts_or_sign_in, receipt_email_client, ' + RECEIPT_LANGUAGE_CLIENT_COLUMNS + ')',
      )
      .eq('tenant_id', tenantId)
      .eq('id', paymentId)
      .maybeSingle();
    if (error) throw error;
    const payment = (data as unknown as ReceiptPayment | null) ?? null;
    if (!payment) return null;
    const made = !!(payment.external_document_number || payment.external_document_id);
    if (!made) return { ...payment, studio_sent_at: null };
    try {
      return { ...payment, studio_sent_at: await PaymentReceiptService.studioCopySentAt(tenantId, paymentId) };
    } catch {
      // The receipt can still be opened and sent; the screen says that this one date couldn't be read.
      return { ...payment, studio_sent_unknown: true };
    }
  },

  /** then 'later': Make receipt (nothing is sent). then 'email': Send all on Finance > Payments (emailed once made). */
  create: (paymentId: string, then: 'email' | 'later', comment?: string) =>
    call({ action: 'create', payment_id: paymentId, then, ...(comment ? { comment } : {}) }),
  /** Saves the comment for its receipt, until the receipt is made; null goes back to the wording it starts with. */
  async saveComment(paymentId: string, comment: string | null): Promise<void> {
    await call({ action: 'comment', payment_id: paymentId, comment: comment ?? '' });
  },
  /** Send receipt: to the client, to the studio itself, or both. */
  sendEmail: (paymentId: string, to: ReceiptEmails) =>
    call({ action: 'send', payment_id: paymentId, to_client: to.client, to_studio: to.me }),
  whatsapp: (paymentId: string) => call({ action: 'whatsapp', payment_id: paymentId }),
  resolveUnsure: (paymentId: string, found: boolean) => call({ action: 'resolve_unsure', payment_id: paymentId, found }),

  /** Open receipt: a short-lived link to this payment's receipt file. Null when there is none. */
  async fileUrl(paymentId: string): Promise<string | null> {
    const { data, error } = await supabase.functions.invoke('admin-resend-document', {
      body: { action: 'file', payment_id: paymentId },
    });
    const parsed = await parseFunctionInvokeBody(data, error);
    return typeof parsed?.url === 'string' ? parsed.url : null;
  },

  /** Receipts for your accountant: short-lived links to the receipt files of these payments. */
  async fileUrls(paymentIds: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (let i = 0; i < paymentIds.length; i += 100) {
      const { data, error } = await supabase.functions.invoke('admin-resend-document', {
        body: { action: 'files', payment_ids: paymentIds.slice(i, i + 100) },
      });
      const parsed = await parseFunctionInvokeBody(data, error);
      if (parsed?.ok !== true || !Array.isArray(parsed.files)) throw new Error('files_failed');
      for (const f of parsed.files as Array<{ payment_id: string; url: string }>) out.set(f.payment_id, f.url);
    }
    return out;
  },

  /** Public: where the WhatsApp link's receipt is. Null when the key opens nothing. */
  async open(token: string): Promise<string | null> {
    const { data, error } = await supabase.functions.invoke('admin-resend-document', { body: { action: 'open', token } });
    const parsed = await parseFunctionInvokeBody(data, error);
    return typeof parsed?.url === 'string' ? parsed.url : null;
  },
};

/** The link the client gets on WhatsApp: opens this one receipt, nothing else. */
export function receiptLinkUrl(token: string, origin: string = window.location.origin): string {
  return `${origin}/receipt/${token}`;
}
