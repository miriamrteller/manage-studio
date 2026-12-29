import { type LeadChannel } from './leadChannels.js';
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
export declare const SOURCE_NAME_MAX = 80;
/** "Who sent them" typed as a name: at most 200 characters. */
export declare const SENT_BY_NAME_MAX = 200;
export declare function cleanSourceName(name: string, max?: number): string;
/** Two source names are the same when they only differ in case or spaces (the database's rule). */
export declare function sameSourceName(a: string, b: string): boolean;
export declare function isLeadChannel(value: string | null | undefined): value is LeadChannel;
/**
 * The ready-made channel a typed name stands for, by the channel's words in any of the app's
 * languages (e.g. "Instagram", "Referral", "המלצה"). Null when it is not one of ours.
 */
export declare function channelForName(name: string, labelsByChannel: Partial<Record<LeadChannel, readonly string[]>>): LeadChannel | null;
/**
 * A lead's "came from" as the columns hold it: the studio's own name is source_id, with
 * leads.channel set to 'other' (leads.channel is always set); a ready-made channel is the channel.
 */
export declare function leadCameFrom(lead: {
    channel: string;
    source_id?: string | null;
}): CameFrom;
/** The columns a lead stores for a "came from" choice. */
export declare function leadColumnsFor(cameFrom: CameFrom): {
    channel: LeadChannel;
    source_id: string | null;
};
/** The columns a client (people) stores for where they came from and who sent them. */
export interface ClientCameFromColumns {
    came_from_channel: LeadChannel | null;
    came_from_source_id: string | null;
    referred_by_person_id: string | null;
    referred_by_name: string | null;
}
export declare function clientColumnsFor(cameFrom: CameFrom, sentBy: SentBy): ClientCameFromColumns;
/** Whether a client's columns say anything about where they came from. */
export declare function hasCameFrom(columns: ClientCameFromColumns): boolean;
/** One key per "came from" choice, for lists, filters and counts. */
export declare function cameFromKey(cameFrom: CameFrom): string | null;
export declare function cameFromFromKey(key: string): CameFrom;
//# sourceMappingURL=clientSources.d.ts.map