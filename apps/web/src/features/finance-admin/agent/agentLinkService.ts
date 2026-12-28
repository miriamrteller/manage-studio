import { supabase } from '@/lib/supabase';

/** A studio's private AI assistant link, as its admins see it (never the key or its hash). */
export interface AgentLink {
  id: string;
  name: string;
  show_names: boolean;
  created_at: string;
  switched_off_at: string | null;
  last_used_at: string | null;
  reads_day: string | null;
  reads_count: number;
}

const COLUMNS = 'id, name, show_names, created_at, switched_off_at, last_used_at, reads_day, reads_count';

export const AgentLinkService = {
  /** The studio's links, newest first (RLS: studio admins, own studio). */
  async list(): Promise<AgentLink[]> {
    const { data, error } = await supabase.from('agent_links').select(COLUMNS).order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []) as AgentLink[];
  },

  /** Makes a link. The key comes back once and is never stored in the browser. */
  async create(name: string, showNames: boolean): Promise<{ id: string; key: string }> {
    const { data, error } = await supabase.rpc('create_agent_link', { p_name: name, p_show_names: showNames });
    if (error) throw error;
    return data as unknown as { id: string; key: string };
  },

  async switchOff(id: string): Promise<void> {
    const { error } = await supabase.rpc('switch_off_agent_link', { p_id: id });
    if (error) throw error;
  },
};
