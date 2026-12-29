import { supabase } from '@/lib/supabase';
import type { Json } from '@shared/database.types';
import { preparePaymentScreenshot } from '@/lib/paymentScreenshot';
import { cleanOwnWays, PAY_WAYS_COLUMNS, PROOF_MAX_BYTES, isProofImageType } from '@shared/paymentMethods';
import type { OwnPayWay, PayDirectMethod, PayDirectWay } from '@shared/paymentMethods';

/**
 * Paying the studio directly, everywhere (owner, 23 Nov 2026): the studio's ways (Bit, PayPal,
 * bank transfer, cash, cheque) live on Settings › Online payments (tenant_pay_ways) and show on
 * every payment page. The client picks one; for Bit / bank transfer they can send a
 * screenshot of the payment. Asked for, never required.
 */

/** The studio's own ways to be paid directly (Settings › Online payments). */
export interface StudioPayWays {
  accepts_bit: boolean;
  bit_phone: string | null;
  accepts_paypal: boolean;
  /** The PayPal.Me name alone (paypal.me/<name>). */
  paypal_me: string | null;
  accepts_bank: boolean;
  bank_details: string | null;
  accepts_cash: boolean;
  cash_instructions: string | null;
  accepts_cheque: boolean;
  cheque_instructions: string | null;
  /** The studio's own ways (Zelle, Venmo …), shown while accepts_own is on. */
  accepts_own: boolean;
  own_ways: OwnPayWay[];
}

export const NO_PAY_WAYS: StudioPayWays = {
  accepts_bit: false,
  bit_phone: null,
  accepts_paypal: false,
  paypal_me: null,
  accepts_bank: false,
  bank_details: null,
  accepts_cash: false,
  cash_instructions: null,
  accepts_cheque: false,
  cheque_instructions: null,
  accepts_own: false,
  own_ways: [],
};

/** Which payment page is asking: a /pay link, or an enrolment / booking paid at the studio. */
export type PayDirectTarget =
  | { token: string }
  | { enrolment: { offering_id: string; engagement_id: string; enrolment_token?: string } };

export interface PayDirectView {
  ways: PayDirectWay[];
  amountMinor: number;
  currency: string;
  /** False once the studio has recorded the payment (or it can no longer be paid). */
  payable: boolean;
  chosen: PayDirectMethod | null;
  proofSentAt: string | null;
}

/** One screenshot (or chosen way) for the studio's list. */
export interface ClientPaymentProof {
  id: string;
  pay_method: PayDirectMethod | null;
  proof_path: string | null;
  proof_sent_at: string | null;
  updated_at: string;
  payment_request_id: string | null;
  engagement_id: string | null;
  /** upload: sent on the payment page. email: attached to a reply to a payment email. */
  proof_source: 'upload' | 'email';
  /** The emailed screenshot came from an address that isn't the client's (or parent's). */
  proof_from_other_address: boolean;
  /** Filled in by listProofs. */
  client_name: string | null;
  /** The enrolment's status (enrolments only): 'pending_payment' until the studio confirms. */
  engagement_status: string | null;
  what: string | null;
  amount_minor: number | null;
  currency: string | null;
  image_url: string | null;
}

/** A screenshot forwarded to the studio's payments address, not yet on a payment. */
export interface ScreenshotToMatch {
  id: string;
  proof_path: string;
  from_email: string | null;
  subject: string | null;
  excerpt: string | null;
  received_at: string;
  image_url: string | null;
}

export class PayDirectError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

async function errorCode(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response } | null)?.context;
  if (ctx && typeof ctx.json === 'function') {
    const body = await ctx.json().catch(() => null);
    if (body && typeof body.error === 'string') return body.error;
  }
  return 'server_error';
}

function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? '').replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('read_failed'));
    reader.readAsDataURL(file);
  });
}

export const PayDirectService = {
  async getStudioWays(tenantId: string): Promise<StudioPayWays> {
    const { data, error } = await supabase
      .from('tenant_pay_ways')
      .select(PAY_WAYS_COLUMNS)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return NO_PAY_WAYS;
    const row = data as unknown as Omit<StudioPayWays, 'accepts_own' | 'own_ways'> & { accepts_own?: boolean; own_ways?: unknown };
    return { ...row, accepts_own: row.accepts_own === true, own_ways: cleanOwnWays(row.own_ways) };
  },

  async saveStudioWays(tenantId: string, values: StudioPayWays): Promise<void> {
    const { error } = await supabase
      .from('tenant_pay_ways')
      .upsert(
        { tenant_id: tenantId, ...values, own_ways: cleanOwnWays(values.own_ways) as unknown as Json },
        { onConflict: 'tenant_id' },
      );
    if (error) throw error;
  },

  /** What a payment page shows. Any failure: no ways (the page still works as before). */
  async get(target: PayDirectTarget): Promise<PayDirectView | null> {
    const { data, error } = await supabase.functions.invoke('client-pay-direct', { body: { action: 'get', ...target } });
    if (error || !data) return null;
    return data as PayDirectView;
  },

  async choose(target: PayDirectTarget, method: PayDirectMethod): Promise<void> {
    const { error } = await supabase.functions.invoke('client-pay-direct', { body: { action: 'method', method, ...target } });
    if (error) throw new PayDirectError(await errorCode(error));
  },

  async sendProof(target: PayDirectTarget, picked: File, method?: PayDirectMethod): Promise<void> {
    const file = await preparePaymentScreenshot(picked);
    if (!isProofImageType(file.type)) throw new PayDirectError('proof_not_image');
    if (file.size > PROOF_MAX_BYTES) throw new PayDirectError('proof_too_big');
    const image = await fileToBase64(file);
    const { error } = await supabase.functions.invoke('client-pay-direct', {
      body: { action: 'proof', image, ...(method ? { method } : {}), ...target },
    });
    if (error) throw new PayDirectError(await errorCode(error));
  },

  /** Studio admins: the latest screenshots and chosen ways, newest first, with a link to each picture. */
  async listProofs(limit = 100): Promise<ClientPaymentProof[]> {
    const { data, error } = await supabase
      .from('client_payment_proofs')
      .select('id, pay_method, proof_path, proof_sent_at, updated_at, payment_request_id, engagement_id, proof_source, proof_from_other_address')
      .order('updated_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    const rows = (data ?? []) as Array<
      Omit<ClientPaymentProof, 'client_name' | 'engagement_status' | 'what' | 'amount_minor' | 'currency' | 'image_url'>
    >;
    const requestIds = rows.map((r) => r.payment_request_id).filter((v): v is string => Boolean(v));
    const { data: requests } = requestIds.length
      ? await supabase.from('job_payment_requests').select('id, engagement_id, label, amount_minor, currency').in('id', requestIds)
      : { data: [] };
    const reqById = new Map((requests ?? []).map((r) => [r.id as string, r]));
    const engagementIds = [
      ...new Set(rows.map((r) => r.engagement_id ?? reqById.get(r.payment_request_id ?? '')?.engagement_id).filter((v): v is string => Boolean(v))),
    ];
    const { data: engagements } = engagementIds.length
      ? await supabase.from('engagements').select('id, person_id, offering_id, status').in('id', engagementIds)
      : { data: [] };
    const engById = new Map((engagements ?? []).map((e) => [e.id as string, e]));
    const personIds = [...new Set((engagements ?? []).map((e) => e.person_id as string).filter(Boolean))];
    const offeringIds = [...new Set((engagements ?? []).map((e) => e.offering_id as string).filter(Boolean))];
    const [{ data: people }, { data: offerings }] = await Promise.all([
      personIds.length ? supabase.from('people').select('id, name').in('id', personIds) : Promise.resolve({ data: [] }),
      offeringIds.length ? supabase.from('offerings').select('id, name').in('id', offeringIds) : Promise.resolve({ data: [] }),
    ]);
    const nameById = new Map((people ?? []).map((p) => [p.id as string, p.name as string]));
    const offById = new Map((offerings ?? []).map((o) => [o.id as string, o]));
    const paths = rows.map((r) => r.proof_path).filter((p): p is string => Boolean(p));
    const { data: signed } = paths.length
      ? await supabase.storage.from('payment-proofs').createSignedUrls(paths, 60 * 60)
      : { data: [] };
    const urlByPath = new Map((signed ?? []).map((s) => [s.path ?? '', s.signedUrl ?? null]));
    return rows.map((r) => {
      const req = r.payment_request_id ? reqById.get(r.payment_request_id) : undefined;
      const eng = engById.get(r.engagement_id ?? (req?.engagement_id as string | undefined) ?? '');
      const off = eng ? offById.get(eng.offering_id as string) : undefined;
      return {
        ...r,
        client_name: eng ? nameById.get(eng.person_id as string) ?? null : null,
        engagement_status: r.engagement_id && eng ? ((eng.status as string | undefined) ?? null) : null,
        what: (req?.label as string | undefined) ?? (off?.name as string | undefined) ?? null,
        amount_minor: (req?.amount_minor as number | undefined) ?? null,
        currency: (req?.currency as string | undefined) ?? null,
        image_url: r.proof_path ? urlByPath.get(r.proof_path) ?? null : null,
      };
    });
  },

  /**
   * Screenshots forwarded to the studio's payments address, waiting for the studio to pick
   * whose payment each is (owner, 24 Dec 2026). Newest first, with a picture link.
   */
  async listToMatch(): Promise<ScreenshotToMatch[]> {
    const { data, error } = await supabase
      .from('payment_screenshots_to_match')
      .select('id, proof_path, from_email, subject, excerpt, received_at')
      .order('received_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    const rows = (data ?? []) as Omit<ScreenshotToMatch, 'image_url'>[];
    const paths = rows.map((r) => r.proof_path);
    const { data: signed } = paths.length
      ? await supabase.storage.from('payment-proofs').createSignedUrls(paths, 60 * 60)
      : { data: [] };
    const urlByPath = new Map((signed ?? []).map((s) => [s.path ?? '', s.signedUrl ?? null]));
    return rows.map((r) => ({ ...r, image_url: urlByPath.get(r.proof_path) ?? null }));
  },

  /** Puts a waiting screenshot on the payment the studio picked. Never marks it paid. */
  async matchScreenshot(id: string, payment: { requestId: string | null; engagementId: string }): Promise<void> {
    const { error } = await supabase.rpc('match_payment_screenshot', {
      p_id: id,
      p_payment_request_id: payment.requestId ?? undefined,
      p_engagement_id: payment.requestId ? undefined : payment.engagementId,
    });
    if (error) throw error;
  },

  /** Not a payment screenshot: the picture is deleted and the row goes. */
  async dismissScreenshot(row: Pick<ScreenshotToMatch, 'id' | 'proof_path'>): Promise<void> {
    await supabase.storage.from('payment-proofs').remove([row.proof_path]);
    const { error } = await supabase.rpc('dismiss_payment_screenshot', { p_id: row.id });
    if (error) throw error;
  },

  /**
   * Studio admins: what the client sent for one enrolment (the way they picked and their
   * screenshot), or null when they sent nothing. Used where the studio confirms the payment.
   */
  async getEnrolmentProof(engagementId: string): Promise<EnrolmentProof | null> {
    const { data, error } = await supabase
      .from('client_payment_proofs')
      .select('pay_method, proof_path, proof_sent_at')
      .eq('engagement_id', engagementId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const row = data as { pay_method: PayDirectMethod | null; proof_path: string | null; proof_sent_at: string | null };
    let imageUrl: string | null = null;
    if (row.proof_path) {
      const { data: signed } = await supabase.storage.from('payment-proofs').createSignedUrl(row.proof_path, 60 * 60);
      imageUrl = signed?.signedUrl ?? null;
    }
    return { payMethod: row.pay_method, proofSentAt: row.proof_sent_at, imageUrl };
  },
};

/** One enrolment's pay-direct details, for the studio. */
export interface EnrolmentProof {
  payMethod: PayDirectMethod | null;
  proofSentAt: string | null;
  /** A link to the screenshot, valid for an hour. */
  imageUrl: string | null;
}
