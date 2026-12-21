import { supabase } from '@/lib/supabase';
import type { IdeaStage } from '@shared/ideas';

/** The studio's view of its idea: its words, the plan lines and where it stands. */
export interface StudioIdea {
  id: string;
  message: string;
  stage: IdeaStage;
  plan: { what: string; where: string; todo: string } | null;
  rounds: number;
  maxRounds: number;
}

type StudioAction = { action: 'get' } | { action: 'accept' } | { action: 'suggest'; text: string };

/** Studio admin: read the idea, say "Yes, that's it", or suggest changes. */
export async function studioIdea(id: string, act: StudioAction): Promise<StudioIdea> {
  const { data, error } = await supabase.functions.invoke('studio-idea', { body: { id, ...act } });
  const idea = (data as { idea?: StudioIdea } | null)?.idea;
  if (error || !idea) throw new Error('studio-idea failed');
  return idea;
}

/** Platform owner: Build it, or Not doing with an optional line for the studio. */
export async function decideIdea(id: string, decision: 'build' | 'not_doing', note?: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke('studio-idea', {
    body: { action: 'decide', id, decision, note },
  });
  if (error || (data as { ok?: boolean } | null)?.ok !== true) throw new Error('decide failed');
}
