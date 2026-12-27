import { supabase } from '../../../lib/supabase';
import { FEEDBACK_SCREENSHOT_BUCKET } from '@shared/storageBuckets';
import type { IdeaPlan, IdeaStage } from '@shared/ideas';

export const FEEDBACK_STATUSES = ['new', 'planned', 'done', 'not_doing'] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

/** One "Send feedback" message, as the platform owner sees it on Platform > Feedback. */
export interface FeedbackItem {
  id: string;
  kind: 'bug' | 'idea' | 'help';
  message: string;
  route: string | null;
  screenshot_path: string | null;
  status: FeedbackStatus;
  created_at: string;
  studio_name: string;
  subdomain: string;
  /** The studio's industry (its skin's display name). */
  industry: string | null;
  /** Login email of the admin who sent it, so the owner can reply. */
  sender_email: string | null;
  /** Ideas sent once the plan flow reached the studio; null otherwise. */
  idea_stage: IdeaStage | null;
  idea_plan: IdeaPlan | null;
  /** The studio's suggested changes, oldest first. */
  idea_changes: string[];
  /** The planning run's full plan (markdown), for the owner; null until it is written. */
  idea_full_plan: string | null;
  /** Help: the answer written from the code, waiting for the owner; null until it is written. */
  help_answer: string | null;
  /** Help: for the owner, what was fixed so the next person gets the answer straight away. */
  help_fixed_note: string | null;
  /** Help: when the answer was sent to the studio; null until then. */
  help_sent_at: string | null;
  /** Bugs: the emails to this studio about it (bug confirmed, then fixed); null when none. */
  bug_emails: { issue: number; confirmed_sent_at: string | null; fixed_sent_at: string | null } | null;
}

type Row = {
  id: string;
  kind: FeedbackItem['kind'];
  message: string;
  route: string | null;
  screenshot_path: string | null;
  status: FeedbackStatus;
  created_at: string;
  idea_stage: IdeaStage | null;
  idea_plan: IdeaPlan | null;
  idea_changes: string[] | null;
  idea_full_plan: string | null;
  help_answer: string | null;
  help_fixed_note: string | null;
  help_sent_at: string | null;
  tenants: { name: string; subdomain: string; skin: string; verticals: { display_name: string } | null } | null;
  user_profiles: { email: string | null } | null;
  platform_bug_notices: Array<{ issue: number; confirmed_sent_at: string | null; fixed_sent_at: string | null }> | null;
};

/** Newest first. Only the platform owner can read these (database rules). */
export async function fetchFeedback(): Promise<FeedbackItem[]> {
  const { data, error } = await supabase
    .from('studio_feedback')
    .select(
      'id, kind, message, route, screenshot_path, status, created_at, idea_stage, idea_plan, idea_changes, idea_full_plan, help_answer, help_fixed_note, help_sent_at, tenants(name, subdomain, skin, verticals(display_name)), user_profiles(email), platform_bug_notices(issue, confirmed_sent_at, fixed_sent_at)',
    )
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw new Error(`Failed to fetch feedback: ${error.message}`);
  return ((data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    kind: r.kind,
    message: r.message,
    route: r.route,
    screenshot_path: r.screenshot_path,
    status: r.status,
    created_at: r.created_at,
    studio_name: r.tenants?.name ?? '',
    subdomain: r.tenants?.subdomain ?? '',
    industry: r.tenants?.verticals?.display_name ?? r.tenants?.skin ?? null,
    sender_email: r.user_profiles?.email ?? null,
    idea_stage: r.idea_stage ?? null,
    idea_plan: r.idea_plan ?? null,
    idea_changes: Array.isArray(r.idea_changes) ? r.idea_changes : [],
    idea_full_plan: r.idea_full_plan ?? null,
    help_answer: r.help_answer ?? null,
    help_fixed_note: r.help_fixed_note ?? null,
    help_sent_at: r.help_sent_at ?? null,
    bug_emails: r.platform_bug_notices?.[0] ?? null,
  }));
}

export async function setFeedbackStatus(id: string, status: FeedbackStatus): Promise<void> {
  const { error } = await supabase.from('studio_feedback').update({ status }).eq('id', id);
  if (error) throw new Error(`Failed to change status: ${error.message}`);
}

/** The owner's edit of a help question's answer. */
export async function saveHelpAnswer(id: string, answer: string): Promise<void> {
  const { error } = await supabase.from('studio_feedback').update({ help_answer: answer }).eq('id', id);
  if (error) throw new Error(`Failed to save the answer: ${error.message}`);
}

/** Sends the answer to the studio (refused while sending answers is switched off). */
export async function sendHelpAnswer(id: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke('studio-idea', { body: { action: 'send_help_answer', id } });
  if (error || (data as { ok?: boolean } | null)?.ok !== true) throw new Error('send failed');
}

/** A link to the private screenshot that works for one minute. */
export async function screenshotUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(FEEDBACK_SCREENSHOT_BUCKET).createSignedUrl(path, 60);
  if (error || !data?.signedUrl) throw new Error('Failed to open screenshot');
  return data.signedUrl;
}
