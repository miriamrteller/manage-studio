import { supabase } from '@/lib/supabase';
import type { LeadChannel } from '@shared/leadChannels';
import {
  cleanSourceName,
  clientColumnsFor,
  hasCameFrom,
  isLeadChannel,
  type CameFrom,
  type ClientCameFromColumns,
  type SentBy,
} from '@shared/clientSources';
import type { Json } from '@shared/database.types';
import type { CameFromValue } from './cameFromValue';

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
      .update(clientColumnsFor(cameFrom, sentBy))
      .eq('id', personId);
    if (error) throw error;
  },

  /**
   * The answer ready to save: a new source typed but not yet added with "Add" is added to the
   * studio's list first, so pressing Save never drops it.
   */
  async settle(tenantId: string, value: CameFromValue): Promise<CameFromValue> {
    if (value.typedSource === undefined) return value;
    const { typedSource, ...rest } = value;
    if (!cleanSourceName(typedSource)) return rest;
    const row = await this.addName(tenantId, typedSource, await this.list(tenantId));
    return { ...rest, cameFrom: { channel: null, source_id: row.id } };
  },

  /** What a new client is saved with, or null when the studio left it empty. */
  async columnsForNewClient(tenantId: string, value: CameFromValue): Promise<ClientCameFromColumns | null> {
    const settled = await this.settle(tenantId, value);
    const columns = clientColumnsFor(settled.cameFrom, settled.sentBy);
    return hasCameFrom(columns) ? columns : null;
  },

  /** A client the studio already has: fills what is still empty on their page, never replaces it. */
  async fillForClient(personId: string, columns: ClientCameFromColumns): Promise<void> {
    const { error } = await supabase.rpc('fill_client_came_from', {
      p_person_id: personId,
      p_came_from: columns as unknown as Json,
    });
    if (error) throw error;
  },

  /** The client a booking the studio just made is for (they may be new). */
  async fillForBooking(engagementId: string, columns: ClientCameFromColumns): Promise<void> {
    const { data, error } = await supabase.from('engagements').select('person_id').eq('id', engagementId).single();
    if (error) throw error;
    if (data.person_id) await this.fillForClient(data.person_id, columns);
  },

  /** The studio's client with this email, if there is one, with where they came from. */
  async clientWithEmail(tenantId: string, email: string): Promise<(ClientCameFrom & { id: string; name: string }) | null> {
    const { data, error } = await supabase
      .from('people')
      .select('id, name')
      .eq('tenant_id', tenantId)
      .ilike('email', email.trim().replace(/[\\%_]/g, '\\$&'))
      .limit(1);
    if (error) throw error;
    const found = data?.[0];
    return found ? { id: found.id, name: found.name, ...(await this.getForClient(found.id)) } : null;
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
