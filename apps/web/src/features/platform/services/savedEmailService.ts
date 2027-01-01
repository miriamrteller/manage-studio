import { supabase } from '@/lib/supabase';
import type { Language } from '@shared/i18n/languages';
import type { PastedPerson, SavedEmailSender, SavedEmailWords } from '@shared/savedEmails';
import { type OwnerTestResult, sendOwnerTest } from './studioEmailService';

/** One of OpalSwift's own saved emails (Platform → Emails to studios). */
export interface SavedEmail {
  id: string;
  name: string;
  words: SavedEmailWords;
  /** How many it went to, and how many still wait for their turn. */
  sends: { sent: number; waiting: number; not_sent: number; unsure: number };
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

export type SaveResult = 'saved' | 'name_taken' | 'bad_words' | 'failed';

/** Adds an email (id null), or changes its name and its words in one language. */
export async function saveSavedEmail(id: string | null, email: { name: string; lang: Language; subject: string; html: string }): Promise<SaveResult> {
  const { error } = await supabase.rpc('platform_save_saved_email', {
    // The database takes null for a new one; the generated types don't show it.
    p_id: id as string,
    p_name: email.name,
    p_lang: email.lang,
    p_subject: email.subject,
    p_html: email.html,
  });
  if (!error) return 'saved';
  if (error.message.includes('saved_email_name_taken')) return 'name_taken';
  return error.message.includes('saved_email_bad_words') ? 'bad_words' : 'failed';
}

export type ListedState = 'agreed' | 'new' | 'stopped' | 'already';
export interface ListedPeople {
  people: Array<{ address: string; name: string | null; state: ListedState }>;
  sender: SavedEmailSender | null;
  /** So many go out a day. */
  a_day: number;
}

/** What the database takes for a list: null is HQ's Leads. */
const asList = (people: readonly PastedPerson[] | null) => (people ? people.map(({ email, name }) => ({ email, name })) : undefined);

/** Where everyone on the list stands with this email. Nothing is saved. */
export async function checkSavedEmailPeople(emailId: string, people: readonly PastedPerson[] | null): Promise<ListedPeople> {
  const { data, error } = await supabase.rpc('platform_saved_email_people', { p_email_id: emailId, p_people: asList(people) });
  if (error) throw error;
  return data as unknown as ListedPeople;
}

/** The owner pressed Send: answers how many were added to the queue. `agreed` is the line that was ticked. */
export async function sendSavedEmail(emailId: string, lang: Language, people: readonly PastedPerson[] | null, agreed: string | null): Promise<number> {
  const { data, error } = await supabase.rpc('platform_send_saved_email', {
    p_email_id: emailId,
    p_lang: lang,
    p_people: asList(people),
    p_agreed: agreed ?? undefined,
  });
  if (error) throw error;
  return data;
}

/** Starts sending now. Without it, or if it fails, the next hourly run does. */
export async function startSavedEmails(): Promise<void> {
  const { error } = await supabase.functions.invoke('send-notification', { body: { mode: 'saved_emails' } });
  if (error) throw error;
}

export async function stopSavedEmail(emailId: string): Promise<number> {
  const { data, error } = await supabase.rpc('platform_stop_saved_email', { p_email_id: emailId });
  if (error) throw error;
  return data;
}

/** "Send me a test": the email as people get it, to the signed-in owner only. */
export function sendSavedEmailTest(emailId: string, lang: Language): Promise<OwnerTestResult> {
  return sendOwnerTest({ saved_email: emailId, lang });
}
