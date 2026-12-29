import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RECEIPT_LANGUAGE_CLIENT_COLUMNS, type ReceiptLanguageClient } from '@shared/receiptLanguage';
import { receiptCommentParts, type ReceiptCommentPart } from '@shared/receiptComment';
import { parseLanguage, type Language } from '@shared/i18n/languages';
import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import { queryKeys } from '@/lib/queryKeys';
import { useTenant } from '@/hooks/useTenant';
import { saveTenantSettings } from '@/services/tenantSettings';

/**
 * Finance › Receipt settings (owner, 29 Dec 2026): the studio's receipt defaults, kept once on the
 * studio. Every form that records a payment, and every Make receipt panel, starts from these, and
 * each can be changed there for that one payment. "Email me every receipt" is the same switch as
 * in Settings › Receipts (EmailMeEveryReceipt).
 */
export interface ReceiptSettings {
  /** "Make it now" (true) or "Make it later" (false, the starting choice). */
  makeNow: boolean;
  /** "Email to client" starts ticked. */
  emailClient: boolean;
  /** The details a receipt's comment starts with. */
  commentParts: ReceiptCommentPart[];
  /** The language receipts are made in; null: not chosen (receiptLanguage decides). */
  language: Language | null;
}

export const RECEIPT_SETTINGS_RELEASE = 'receipt_settings';
export const RECEIPT_SETTINGS_PATH = '/admin/finance/receipt-settings';

const COLUMNS = { makeNow: 'receipt_make_now', emailClient: 'receipt_email_client', commentParts: 'receipt_comment_parts', language: 'receipt_language' } as const;

/** Pure: a studio row as its settings (missing columns: their defaults). */
export function receiptSettingsOf(row: Record<string, unknown> | null | undefined): ReceiptSettings {
  return {
    makeNow: row?.receipt_make_now === true,
    emailClient: row?.receipt_email_client !== false,
    commentParts: receiptCommentParts(Array.isArray(row?.receipt_comment_parts) ? (row.receipt_comment_parts as string[]) : null),
    language: parseLanguage(row?.receipt_language) ?? null,
  };
}

export function useReceiptSettings(enabled = true): { data: ReceiptSettings | undefined; isLoading: boolean } {
  const tenant = useTenant();
  const query = useQuery({
    queryKey: queryKeys.receiptSettings(tenant?.id),
    enabled: enabled && !!tenant?.id,
    queryFn: async (): Promise<ReceiptSettings> => {
      const { data, error } = await supabase.from('tenants').select(Object.values(COLUMNS).join(', ')).eq('id', tenant!.id).maybeSingle();
      if (error) throw error;
      return receiptSettingsOf(data as Record<string, unknown> | null);
    },
  });
  return { data: query.data, isLoading: query.isLoading };
}

/** Saves one or more of the settings, and every screen that starts from them follows. */
export function useSaveReceiptSettings(): (change: Partial<ReceiptSettings>) => Promise<void> {
  const tenant = useTenant();
  const queryClient = useQueryClient();
  return async (change) => {
    const columns: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(change)) columns[COLUMNS[k as keyof ReceiptSettings]] = v;
    await saveTenantSettings(tenant!.id, columns);
    await queryClient.invalidateQueries({ queryKey: queryKeys.receiptSettings(tenant?.id) });
  };
}

/** A client's own choice: null = the studio's settings, true = always emailed, false = only when Send is pressed. */
export type ClientReceiptEmail = boolean | null;

export async function saveClientReceiptEmail(tenantId: string, personId: string, choice: ClientReceiptEmail): Promise<void> {
  const { error } = await supabase.from('people').update({ receipt_email_client: choice }).eq('tenant_id', tenantId).eq('id', personId);
  if (error) throw error;
}

/** Pure: whether "Email to client" starts ticked: the client's own choice, else the studio's. */
export function emailsClient(settings: Pick<ReceiptSettings, 'emailClient'> | undefined, own: ClientReceiptEmail | undefined): boolean {
  return own ?? settings?.emailClient ?? true;
}

/** One client's own choice. */
export async function loadClientReceiptEmail(tenantId: string, personId: string): Promise<ClientReceiptEmail> {
  const { data, error } = await supabase.from('people').select('receipt_email_client').eq('tenant_id', tenantId).eq('id', personId).maybeSingle();
  if (error) throw error;
  return (data as { receipt_email_client?: boolean | null } | null)?.receipt_email_client ?? null;
}

/** This client's own receipt language; null: the studio's (owner, 29 Dec 2026). */
export async function loadClientReceiptLanguage(tenantId: string, personId: string): Promise<Language | null> {
  const { data, error } = await supabase.from('people').select('receipt_language').eq('tenant_id', tenantId).eq('id', personId).maybeSingle();
  if (error) throw error;
  return parseLanguage((data as { receipt_language?: string | null } | null)?.receipt_language) ?? null;
}

/** The same with their parent's, for the wording a comment starts with. */
export async function loadReceiptLanguageClient(tenantId: string, personId: string): Promise<ReceiptLanguageClient | null> {
  const { data, error } = await supabase.from('people').select(RECEIPT_LANGUAGE_CLIENT_COLUMNS).eq('tenant_id', tenantId).eq('id', personId).maybeSingle();
  if (error) throw error;
  return data as unknown as ReceiptLanguageClient | null;
}

export async function saveClientReceiptLanguage(tenantId: string, personId: string, language: Language | null): Promise<void> {
  const { error } = await supabase.from('people').update({ receipt_language: language }).eq('tenant_id', tenantId).eq('id', personId);
  if (error) throw error;
}

export interface ClientWithOwnChoice {
  id: string;
  name: string | null;
  receipt_email_client: boolean;
}

/** The studio's clients with their own choice, by name. */
export async function loadClientsWithOwnChoice(tenantId: string): Promise<ClientWithOwnChoice[]> {
  const { data, error } = await supabase
    .from('people')
    .select('id, name, receipt_email_client')
    .eq('tenant_id', tenantId)
    .not('receipt_email_client', 'is', null)
    .order('name')
    .limit(200);
  if (error) throw error;
  return (data ?? []) as ClientWithOwnChoice[];
}

export type ReceiptTestOutcome =
  | { ok: true; to: string; oldReceipt: string | null }
  | { ok: false; reason: 'daily_limit' | 'failed' };

/**
 * "Test email with an old receipt": the receipt email as clients get it, built from the studio's
 * newest receipt, sent only to the signed-in admin (admin-resend-document, action test_email).
 * It only reads: no receipt is made and nothing goes to a client.
 */
export async function sendReceiptTestEmail(): Promise<ReceiptTestOutcome> {
  try {
    const { data, error } = await supabase.functions.invoke('admin-resend-document', { body: { action: 'test_email' } });
    const body = (await parseFunctionInvokeBody(data, error)) as
      | { ok?: boolean; to?: string; old_receipt?: string | null; reason?: string; error?: string }
      | null;
    if (body?.ok && typeof body.to === 'string') return { ok: true, to: body.to, oldReceipt: body.old_receipt ?? null };
    return { ok: false, reason: body?.reason === 'daily_limit' ? 'daily_limit' : 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}
