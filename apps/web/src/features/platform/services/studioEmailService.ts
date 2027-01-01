import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import { supabase } from '@/lib/supabase';
import type { Language } from '@shared/i18n/languages';
import { studioEmailSettings, type StudioEmailFacts, type StudioEmailSetting, type StudioTip } from '@shared/studioTips';

/** Platform → Emails to studios: the owner's settings and where each studio stands. */
export interface StudioEmailsData {
  settings: Record<StudioTip, StudioEmailSetting>;
  studios: StudioEmailFacts[];
}

export async function fetchStudioEmails(): Promise<StudioEmailsData> {
  const { data, error } = await supabase.rpc('platform_studio_emails');
  if (error) throw error;
  const found = (data ?? {}) as unknown as {
    settings?: Parameters<typeof studioEmailSettings>[0];
    studios?: StudioEmailFacts[];
  };
  return { settings: studioEmailSettings(found.settings ?? []), studios: found.studios ?? [] };
}

export async function saveStudioEmail(tip: StudioTip, setting: StudioEmailSetting): Promise<void> {
  const { error } = await supabase.rpc('save_platform_studio_email', {
    p_tip: tip,
    p_enabled: setting.enabled,
    p_days: setting.days,
    p_hour: setting.hour,
  });
  if (error) throw error;
}

export type OwnerTestResult = { ok: true; to: string } | { ok: false; reason: 'daily_limit' | 'failed' };

/** One of OpalSwift's own emails as it goes out, to the signed-in owner only. */
export async function sendOwnerTest(email: Record<string, string>): Promise<OwnerTestResult> {
  try {
    const { data, error } = await supabase.functions.invoke('send-auto-email-test', { body: email });
    const body = await parseFunctionInvokeBody(data, error);
    if (!error && body && typeof body.to === 'string') return { ok: true, to: body.to };
    return { ok: false, reason: body?.error === 'daily_limit' ? 'daily_limit' : 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** "Send me a test": the email as studios get it. */
export function sendStudioTipTest(tip: StudioTip, lang: Language): Promise<OwnerTestResult> {
  return sendOwnerTest({ studio_tip: tip, lang });
}
