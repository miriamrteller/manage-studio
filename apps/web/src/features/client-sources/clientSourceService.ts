import { supabase } from '@/lib/supabase';
import type { LeadChannel } from '@shared/leadChannels';
import { cleanSourceName, isLeadChannel, type CameFrom, type SentBy } from '@shared/clientSources';

/** A row of client_sources: the studio's own name, or a ready-made channel it hid. */
export interface ClientSourceRow {
  id: string;
  name: string | null;
  channel: LeadChannel | null;
  hidden: boolean;
}

/** A client's "came from" and "who sent them", with the sender's name when it is a client. */
export interface ClientCameFrom {
  cameFrom: CameFrom;
  sentBy: SentBy;
  sentByClientName: string | null;
}

export interface SentClient {
  id: string;
  name: string;
  created_at: string;
}

/** Where clients come from (owner, 24 Dec 2026): the studio's list and each client's answer. */
export const ClientSourceService = {
  async list(tenantId: string): Promise<ClientSourceRow[]> {
    const { data, error } = await supabase
      .from('client_sources')
      .select('id, name, channel, hidden')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return (data ?? []).map((r) => ({ ...r, channel: isLeadChannel(r.channel) ? r.channel : null }));
  },

  /** Adds the studio's own name, or returns the one it already has (case and spaces ignored). */
  async addName(tenantId: string, name: string, existing: ClientSourceRow[]): Promise<ClientSourceRow> {
    const clean = cleanSourceName(name);
    const same = existing.find((r) => r.name && r.name.toLocaleLowerCase() === clean.toLocaleLowerCase());
    if (same) {
      if (same.hidden) await this.setHidden(same.id, false);
      return { ...same, hidden: false };
    }
    const { data, error } = await supabase
      .from('client_sources')
      .insert({ tenant_id: tenantId, name: clean })
      .select('id, name, channel, hidden')
      .single();
    if (error) throw error;
    return { ...data, channel: null };
  },

  async rename(id: string, name: string): Promise<void> {
    const { error } = await supabase.from('client_sources').update({ name: cleanSourceName(name) }).eq('id', id);
    if (error) throw error;
  },

  async setHidden(id: string, hidden: boolean): Promise<void> {
    const { error } = await supabase.from('client_sources').update({ hidden }).eq('id', id);
    if (error) throw error;
  },

  /** Hide or show one of our ready-made channels for this studio. */
  async setChannelHidden(tenantId: string, channel: LeadChannel, hidden: boolean, existing: ClientSourceRow[]) {
    const row = existing.find((r) => r.channel === channel);
    if (row) return this.setHidden(row.id, hidden);
    if (!hidden) return;
    const { error } = await supabase.from('client_sources').insert({ tenant_id: tenantId, channel, hidden: true });
    if (error) throw error;
  },

  async getForClient(personId: string): Promise<ClientCameFrom> {
    const { data, error } = await supabase
      .from('people')
      .select('came_from_channel, came_from_source_id, referred_by_person_id, referred_by_name')
      .eq('id', personId)
      .single();
    if (error) throw error;
    let sentByClientName: string | null = null;
    if (data.referred_by_person_id) {
      const sender = await supabase.from('people').select('name').eq('id', data.referred_by_person_id).maybeSingle();
      if (sender.error) throw sender.error;
      sentByClientName = sender.data?.name ?? null;
    }
    return {
      cameFrom: {
        channel: isLeadChannel(data.came_from_channel) ? data.came_from_channel : null,
        source_id: data.came_from_source_id,
      },
      sentBy: { person_id: data.referred_by_person_id, name: data.referred_by_name },
      sentByClientName,
    };
  },

  async saveForClient(personId: string, cameFrom: CameFrom, sentBy: SentBy): Promise<void> {
    const { error } = await supabase
      .from('people')
      .update({
        came_from_channel: cameFrom.source_id ? null : cameFrom.channel,
        came_from_source_id: cameFrom.source_id,
        referred_by_person_id: sentBy.person_id,
        referred_by_name: sentBy.person_id ? null : sentBy.name?.trim() || null,
      })
      .eq('id', personId);
    if (error) throw error;
  },

  /** The clients this client sent to the studio, newest first. */
  async clientsSentBy(personId: string): Promise<SentClient[]> {
    const { data, error } = await supabase
      .from('people')
      .select('id, name, created_at')
      .eq('referred_by_person_id', personId)
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) throw error;
    return data ?? [];
  },
};
