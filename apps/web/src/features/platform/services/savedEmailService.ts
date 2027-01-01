import { supabase } from '@/lib/supabase';
import type { SavedEmailWords } from '@shared/savedEmails';

/** One of OpalSwift's own saved emails (Platform → Emails to studios). */
export interface SavedEmail {
  id: string;
  name: string;
  words: SavedEmailWords;
  /** The email the first studios from one link get by themselves; null for every other one. */
  welcome: { enabled: boolean; places: number; given: number } | null;
}

export async function fetchSavedEmails(): Promise<SavedEmail[]> {
  const { data, error } = await supabase.rpc('platform_saved_emails');
  if (error) throw error;
  return (data ?? []) as unknown as SavedEmail[];
}

/** The email's words without its layout, for places that take plain text only. */
function plainText(html: string): string {
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|h\d|div)>/gi, '\n\n$&'), 'text/html');
  return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
}

/** Copies the email with its layout, ready to paste into a new message. False when the browser refuses. */
export async function copySavedEmail(html: string): Promise<boolean> {
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plainText(html)], { type: 'text/plain' }),
      }),
    ]);
    return true;
  } catch {
    return false;
  }
}
