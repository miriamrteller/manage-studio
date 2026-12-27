import type { TakbullReceiptSettings } from '@shared/takbullReceiptSettings';
import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';

/**
 * "Your receipts" (Settings > Payments, Takbull): read and save the studio's receipt note and
 * email texts in its own Takbull account, through verify-takbull-credentials.
 */
export interface TakbullReceiptsLoaded {
  current: TakbullReceiptSettings;
  /** Receipts for your accountant: OpalSwift keeps a copy of every receipt once this is saved. */
  keepsCopies: boolean;
  studio: { name: string; email: string; language: string; logoUrl: string | null };
}

async function call(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('verify-takbull-credentials', { body });
  return parseFunctionInvokeBody(data, error);
}

export async function loadTakbullReceiptSettings(): Promise<TakbullReceiptsLoaded> {
  const body = await call({ action: 'receipt_settings' });
  if (body?.ok !== true || !body.current || !body.studio) throw new Error('load_failed');
  return {
    current: body.current as TakbullReceiptSettings,
    keepsCopies: body.keepsCopies === true,
    studio: body.studio as TakbullReceiptsLoaded['studio'],
  };
}

/** Saves what the studio pressed Save on. Throws the reason code: too_long, copy_email or save_failed. */
export async function saveTakbullReceiptSettings(settings: TakbullReceiptSettings): Promise<void> {
  const body = await call({ action: 'save_receipt_settings', settings });
  if (body?.ok === true) return;
  throw new Error(body?.code === 'too_long' || body?.code === 'copy_email' ? String(body.code) : 'save_failed');
}
