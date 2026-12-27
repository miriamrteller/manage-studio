import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import type { Language } from '@shared/i18n/languages';
import {
  MESSAGE_READ_MAX_CHARS,
  MESSAGE_READ_MAX_CHOICES,
  type MessageReadChoice,
  type MessageReadForm,
  type MessageReading,
} from '@shared/messageReading';

/** Release id of Paste a message (packages/shared/src/releases.ts). */
export const PASTE_MESSAGE_RELEASE = 'paste_message';

export type MessageReadResult =
  | { ok: true; reading: MessageReading }
  | { ok: false; reason: 'not_read' | 'daily_limit' | 'unavailable' };

/**
 * Sends the pasted text to the AI to fill in the open window. Only the text, which window it is
 * and (for a new project) the studio's package names go: nothing else from the studio.
 */
export async function readPastedMessage(input: {
  text: string;
  form: MessageReadForm;
  language: Language;
  choices?: readonly MessageReadChoice[];
}): Promise<MessageReadResult> {
  const text = input.text.trim().slice(0, MESSAGE_READ_MAX_CHARS);
  if (text.length < 3) return { ok: false, reason: 'not_read' };
  try {
    // The AI helpers share one server function (Edge Functions are capped per project).
    const { data, error } = await supabase.functions.invoke('translate-email-text', {
      body: {
        task: 'read_message',
        text,
        form: input.form,
        language: input.language,
        choices: input.form === 'project' ? (input.choices ?? []).slice(0, MESSAGE_READ_MAX_CHOICES) : undefined,
      },
    });
    if (!error && data?.reading) return { ok: true, reading: data.reading as MessageReading };
    const body = await parseFunctionInvokeBody(error ? null : data, error);
    if (body?.error === 'daily_limit') return { ok: false, reason: 'daily_limit' };
    if (body?.error === 'not_read') return { ok: false, reason: 'not_read' };
    return { ok: false, reason: 'unavailable' };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}
