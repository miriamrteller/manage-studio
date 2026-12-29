import { LEAD_CHANNELS, type LeadChannel } from './leadChannels.js';

/**
 * Where a lead or client came from (owner, 24 Dec 2026): one of our ready-made channels
 * (LEAD_CHANNELS) or one of the studio's own names (client_sources), never both, and who
 * sent them: a client of the studio, or a name as typed.
 */
export interface CameFrom {
  channel: LeadChannel | null;
  source_id: string | null;
}

export interface SentBy {
  person_id: string | null;
  name: string | null;
}

/** A studio's own source name as stored: spaces trimmed and joined, at most 80 characters. */
export const SOURCE_NAME_MAX = 80;
/** "Who sent them" typed as a name: at most 200 characters. */
export const SENT_BY_NAME_MAX = 200;

export function cleanSourceName(name: string, max = SOURCE_NAME_MAX): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Two source names are the same when they only differ in case or spaces (the database's rule). */
export function sameSourceName(a: string, b: string): boolean {
  return cleanSourceName(a).toLocaleLowerCase() === cleanSourceName(b).toLocaleLowerCase();
}

export function isLeadChannel(value: string | null | undefined): value is LeadChannel {
  return !!value && (LEAD_CHANNELS as readonly string[]).includes(value);
}

/**
 * The ready-made channel a typed name stands for, by the channel's words in any of the app's
 * languages (e.g. "Instagram", "Referral", "המלצה"). Null when it is not one of ours.
 */
export function channelForName(
  name: string,
  labelsByChannel: Partial<Record<LeadChannel, readonly string[]>>,
): LeadChannel | null {
  const clean = cleanSourceName(name);
  if (!clean) return null;
  if (isLeadChannel(clean.toLowerCase())) return clean.toLowerCase() as LeadChannel;
  for (const channel of LEAD_CHANNELS) {
    if ((labelsByChannel[channel] ?? []).some((label) => sameSourceName(label, clean))) return channel;
  }
  return null;
}

/**
 * A lead's "came from" as the columns hold it: the studio's own name is source_id, with
 * leads.channel set to 'other' (leads.channel is always set); a ready-made channel is the channel.
 */
export function leadCameFrom(lead: { channel: string; source_id?: string | null }): CameFrom {
  if (lead.source_id) return { channel: null, source_id: lead.source_id };
  return { channel: isLeadChannel(lead.channel) ? lead.channel : null, source_id: null };
}

/** The columns a lead stores for a "came from" choice. */
export function leadColumnsFor(cameFrom: CameFrom): { channel: LeadChannel; source_id: string | null } {
  if (cameFrom.source_id) return { channel: 'other', source_id: cameFrom.source_id };
  return { channel: cameFrom.channel ?? 'other', source_id: null };
}

/** The columns a client (people) stores for where they came from and who sent them. */
export interface ClientCameFromColumns {
  came_from_channel: LeadChannel | null;
  came_from_source_id: string | null;
  referred_by_person_id: string | null;
  referred_by_name: string | null;
}

export function clientColumnsFor(cameFrom: CameFrom, sentBy: SentBy): ClientCameFromColumns {
  return {
    came_from_channel: cameFrom.source_id ? null : cameFrom.channel,
    came_from_source_id: cameFrom.source_id,
    referred_by_person_id: sentBy.person_id,
    referred_by_name: sentBy.person_id ? null : sentBy.name?.trim() || null,
  };
}

/** Whether a client's columns say anything about where they came from. */
export function hasCameFrom(columns: ClientCameFromColumns): boolean {
  return Object.values(columns).some((value) => value !== null);
}

/** One key per "came from" choice, for lists, filters and counts. */
export function cameFromKey(cameFrom: CameFrom): string | null {
  if (cameFrom.source_id) return `s:${cameFrom.source_id}`;
  if (cameFrom.channel) return `c:${cameFrom.channel}`;
  return null;
}

export function cameFromFromKey(key: string): CameFrom {
  if (key.startsWith('s:')) return { channel: null, source_id: key.slice(2) };
  const channel = key.startsWith('c:') ? key.slice(2) : key;
  return { channel: isLeadChannel(channel) ? channel : null, source_id: null };
}
