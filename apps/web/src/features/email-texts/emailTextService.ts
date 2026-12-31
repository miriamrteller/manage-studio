import { useQuery } from '@tanstack/react-query';
import { mergeEmailTexts, type EmailTextKey, type EmailTextSet } from '@shared/index';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import queryClient from '@/lib/query-client';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import type { Language } from '@shared/i18n/languages';

/**
 * The studio's own words in the emails it sends (owner, 17 Dec 2026), saved in tenants.email_texts.
 * See packages/shared/src/emailTexts.ts.
 */
export const EMAIL_TEXTS_QUERY_KEY = 'email-texts';

/** tenants.email_texts as saved (every email's words). */
export function useEmailTexts(enabled = true) {
  const tenant = useTenant();
  return useQuery({
    queryKey: [EMAIL_TEXTS_QUERY_KEY, tenant?.id],
    enabled: enabled && Boolean(tenant?.id),
    queryFn: async (): Promise<unknown> => {
      const { data, error } = await supabase.from('tenants').select('email_texts').eq('id', tenant!.id).single();
      if (error) throw error;
      return (data as { email_texts?: unknown } | null)?.email_texts ?? {};
    },
  });
}

/** Saves one email's words, keeping every other email's words. */
export async function saveEmailTexts(tenantId: string, key: EmailTextKey, set: EmailTextSet): Promise<void> {
  const { data: current, error: readError } = await supabase
    .from('tenants')
    .select('email_texts')
    .eq('id', tenantId)
    .single();
  if (readError) throw readError;
  const merged = mergeEmailTexts((current as { email_texts?: unknown } | null)?.email_texts, key, set);
  const { error } = await supabase.from('tenants').update({ email_texts: merged as never }).eq('id', tenantId);
  if (error) throw error;
  await queryClient.invalidateQueries({ queryKey: [EMAIL_TEXTS_QUERY_KEY] });
}

/** The same words in the other language, or null when they could not be written. */
export async function translateWords(text: string, from: Language): Promise<string | null> {
  try {
    const { data, error } = await supabase.functions.invoke('translate-email-text', { body: { text, from } });
    const body = await parseFunctionInvokeBody(data, error);
    return !error && body && typeof body.text === 'string' && body.text.trim() ? body.text.trim() : null;
  } catch {
    return null;
  }
}

export type EmailTestResult = { ok: true; to: string } | { ok: false; reason: 'daily_limit' | 'failed' };

/**
 * "Send a test email to me" (owner, 29 Dec 2026): one email with the words as typed, in one
 * language, to the signed-in admin only. Nothing is saved, sent to a client or made.
 */
export async function sendEmailTextTest(input: { email_key: EmailTextKey; lang: Language; words: EmailTextSet }): Promise<EmailTestResult> {
  try {
    const { data, error } = await supabase.functions.invoke('send-auto-email-test', { body: input });
    const body = await parseFunctionInvokeBody(data, error);
    if (!error && body && typeof body.to === 'string') return { ok: true, to: body.to };
    return { ok: false, reason: body?.error === 'daily_limit' ? 'daily_limit' : 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}
